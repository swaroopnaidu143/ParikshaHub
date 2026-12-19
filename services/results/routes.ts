import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { dateTime, snapshot, type Event } from '../../packages/contracts/events.js';
import { all, databaseTime, db, emit, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { meritOrder } from '../examination/scoring.js';

type Mark = z.infer<typeof snapshot>['marks'][number];
type Entry = Mark & { rank: number; selection: string | null };
type Release = {
  revision: number; runId: string; reason: string; publishAt: string; vacancies: number;
  correlationId: string; expected: number; publishedAt?: string;
};

export async function handleResults(tx: Tx, event: Event) {
  const data = snapshot.parse(event.payload);
  const rows = meritOrder(data.marks);
  await insert(tx, 'snapshot', data.runId, { ...data, marks: rows });
}

async function verifyRun(runId: string, action?: 'seal' | 'close') {
  const response = await fetch('http://examination:3000/internal/final-run/' + runId + (action ? '/' + action : ''), { method: action ? 'POST' : 'GET',
    headers: { 'x-internal-token': config.INTERNAL_TOKEN }, signal: AbortSignal.timeout(4_000),
  }).catch(() => { throw new HttpError(503, 'Examination readiness check unavailable'); });
  if (!response.ok) throw new HttpError(response.status === 409 ? 409 : 503, 'Scoring run is not ready for publication');
}

async function visible(tx: Tx) {
  const head = (await get<{ revision: number }>(tx, 'head', 'published'))?.data;
  const release = head && (await get<Release>(tx, 'release', String(head.revision)))?.data;
  if (!release?.publishedAt || Date.parse(release.publishAt) > (await databaseTime(tx)).getTime()) return null;
  return release;
}

export async function publishDue() {
  return transact(async tx => {
    await lock(tx, 'publication');
    const sealed = (await get<{ runId: string }>(tx, 'seal-release', 'pending'))?.data;
    if (sealed) {
      await verifyRun(sealed.runId, 'close');
      await tx.record.delete({ where: { namespace_id: { namespace: 'seal-release', id: 'pending' } } });
      return true;
    }
    const release = (await get<Release>(tx, 'schedule', 'pending'))?.data;
    const now = await databaseTime(tx);
    if (!release || Date.parse(release.publishAt) > now.getTime()) return false;
    await verifyRun(release.runId, 'seal');
    const prepared = (await get<z.infer<typeof snapshot>>(tx, 'snapshot', release.runId))?.data;
    if (!prepared || prepared.resolved !== prepared.expected) throw new HttpError(409, 'Result snapshot is incomplete');
    const ranked = prepared.marks.map((mark, index): Entry => ({
      ...mark, rank: index + 1, selection: index < release.vacancies ? randomUUID() : null,
    }));
    const revision = String(release.revision);
    const prior = release.revision > 1 ? String(release.revision - 1) : null;
    const priorRows = prior ? await all<Entry>(tx, 'result:' + prior) : [];
    const priorRelease = prior && (await get<Release>(tx, 'release', prior))?.data;
    const priorSnapshot = priorRelease && (await get<z.infer<typeof snapshot>>(tx, 'snapshot', priorRelease.runId))?.data;
    const affected = new Set(priorSnapshot ? priorSnapshot.candidates : priorRows.map(row => row.id));
    const retired = priorRows.filter(row => row.data.selection).map(row => row.data.selection);
    await tx.record.deleteMany({ where: { namespace: 'selection-active', id: { in: retired.filter((id): id is string => Boolean(id)) } } });

    if (ranked.length) await tx.record.createMany({
      data: ranked.map(entry => ({
        namespace: 'result:' + revision, id: entry.candidateId, version: 1, data: entry,
      })),
    });
    const selected = ranked.filter((entry): entry is Entry & { selection: string } => entry.selection !== null);
    if (selected.length) await tx.record.createMany({ data: selected.flatMap(entry => [
      { namespace: 'selection-active', id: entry.selection, version: 1, data: { revision: release.revision, rank: entry.rank } },
      { namespace: 'selection-history', id: entry.selection, version: 1, data: { revision: release.revision, rank: entry.rank, candidateId: entry.candidateId } },
    ]) });
    for (const id of prepared.candidates) affected.add(id);
    const committedAt = await databaseTime(tx);
    await insert(tx, 'release', revision, { ...release, publishedAt: committedAt.toISOString() });
    await insert(tx, 'seal-release', 'pending', { runId: release.runId });
    await save(tx, 'head', 'published', { revision: release.revision });
    await tx.record.delete({ where: { namespace_id: { namespace: 'schedule', id: 'pending' } } });
    await emit(tx, release.revision === 1 ? 'ResultPublished' : 'ResultRevisionPublished', 'results', release.revision,
      release.correlationId, { revision: release.revision, reason: release.reason, candidates: [...affected] });
    return true;
  });
}

export function registerResults(app: Express) {
  app.post('/schedule', async (req, res) => {
    actor(req, 'board');
    const input = z.object({
      runId: z.uuid(), publishAt: dateTime, reason: z.string().trim().min(3).max(500),
      vacancies: z.number().int().nonnegative().max(900000),
    }).parse(req.body);
    const release = await transact(async tx => {
      await lock(tx, 'publication');
      const prepared = await get<z.infer<typeof snapshot>>(tx, 'snapshot', input.runId);
      if (!prepared) throw new HttpError(409, 'Scoring snapshot has not arrived');
      await verifyRun(input.runId);
      const current = await visible(tx);
      if (current?.runId === input.runId) throw new HttpError(409, 'A correction requires a new scoring run');
      const pending = await get<Release>(tx, 'schedule', 'pending');
      if (pending && pending.data.runId !== input.runId) {
        let stale = false;
        try {
          await verifyRun(pending.data.runId);
        } catch (error) {
          if (error instanceof HttpError && error.status === 409) stale = true;
          else throw error;
        }
        if (!stale) throw new HttpError(409, 'Another revision is already scheduled');
      }
      if (pending?.data.runId === input.runId) return pending.data;
      const next = { ...input, revision: (current?.revision ?? 0) + 1, correlationId: correlation(req), expected: prepared.data.expected };
      await save(tx, 'schedule', 'pending', next);
      return next;
    });
    res.status(202).json(release);
  });
  app.get('/me', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const release = await visible(db);
    if (!release) throw new HttpError(404, 'Results have not been published');
    const result = await get<Entry>(db, 'result:' + release.revision, id);
    res.json({ release, result: result?.data ?? null, disposition: result ? 'scored' : 'no-result' });
  });
  app.get('/me/history', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const releases = await all<Release>(db, 'release');
    res.json(await Promise.all(releases.sort((a, b) => a.data.revision - b.data.revision).map(async row => ({
      release: row.data, result: (await get<Entry>(db, 'result:' + row.id, id))?.data ?? null,
    }))));
  });
  app.get('/revisions', async (req, res) => {
    actor(req, 'department', 'board');
    res.json((await all<Release>(db, 'release')).map(row => row.data).sort((a, b) => a.revision - b.revision));
  });
  app.get('/revisions/:revision/selections', async (req, res) => {
    actor(req, 'department', 'board');
    const revision = z.string().regex(/^[1-9][0-9]*$/).parse(req.params.revision);
    const release = await get<Release>(db, 'release', revision);
    if (!release) throw new HttpError(404, 'Release not found');
    const records = await all<Entry>(db, 'result:' + revision);
    res.json({ release: release.data, selections: records.filter(row => row.data.selection).map(({ data }) => ({
      candidateId: data.candidateId, rank: data.rank, marks: data.normalCents / 100, credential: data.selection,
    })).sort((a, b) => a.rank - b.rank) });
  });
  app.get('/selections/verify/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const selection = await get<{ revision: number; rank: number }>(db, 'selection-active', id);
    const current = await visible(db);
    if (!selection || !current || selection.data.revision !== current.revision) throw new HttpError(404, 'Selection is invalid');
    res.json({ valid: true, ...selection.data });
  });
  app.get('/audit', async (req, res) => {
    actor(req, 'board');
    const releases = (await all<Release>(db, 'release')).sort((a, b) => a.data.revision - b.data.revision);
    const active = await all<{ revision: number }>(db, 'selection-active');
    res.json({ checks: {
      I6: releases.every(row => row.data.publishedAt && Date.parse(row.data.publishedAt) >= Date.parse(row.data.publishAt)),
      I7: releases.every((row, index) => row.data.revision === index + 1 && row.data.reason.length > 0),
      I8_selection: active.every(row => row.data.revision === releases.length),
    }, published: releases.length, activeSelections: active.length });
  });
}
