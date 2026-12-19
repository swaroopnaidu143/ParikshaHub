import { createHash, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError, internal, provider } from '../../packages/config/http.js';
import { payloads, type Event } from '../../packages/contracts/events.js';
import { getObject, imageInput, putObject } from '../../packages/data/objects.js';
import { all, db, emit, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { normaliseCents, population, rawScore, type Question } from './scoring.js';

const option = z.enum(['A','B','C','D','E']);
const answersInput = z.array(option.nullable()).min(1).max(150);
const question = z.object({ accepted: z.array(option).max(5), dropped: z.boolean().default(false) })
  .refine(item => item.dropped || item.accepted.length > 0, 'Enter an accepted answer or drop the question');
const keyInput = z.object({
  papers: z.record(z.string().min(1).max(150), z.array(question).min(1).max(150)),
  final: z.boolean(), reason: z.string().trim().min(3).max(500),
}).refine(input => Object.keys(input.papers).length > 0, 'Enter at least one shift');
type Key = z.infer<typeof keyInput>;
type Roster = z.infer<typeof payloads.SeatAllocated> & { active: boolean; version: number };
type Attendance = { present: boolean; revision: number; credential: string };
type Sheet = {
  id: string; candidateId: string; credential: string; imageKey: string; mime: string;
  answers: (string | null)[]; state: 'accepted' | 'review' | 'rejected'; reason?: string;
};
type Objection = {
  candidateId: string; keyVersion: number; shift: string; question: number; reason: string;
  status: 'unpaid' | 'paid' | 'rejected' | 'upheld';
};
type RefundIntent = { reason: string; requestId: string; nextCheck: number; completed: boolean };
const providerState = z.object({ status: z.enum(['success', 'pending', 'failure']), amount: z.literal(10000) });

async function upsertRoster(tx: Tx, event: Event) {
  await lock(tx, 'examination');
  const old = await get<Roster>(tx, 'roster', event.aggregateId);
  if (old && old.data.version >= event.aggregateVersion) return;
  if (event.eventType === 'SeatAllocated') {
    const data = payloads.SeatAllocated.parse(event.payload);
    await save(tx, 'roster', data.candidateId, { ...data, active: true, version: event.aggregateVersion });
  } else if (old) {
    await save(tx, 'roster', event.aggregateId, { ...old.data, active: false, version: event.aggregateVersion });
  } else {
    throw new Error('Assignment has not arrived');
  }
}
export const handleExamination = upsertRoster;

async function currentRoster(tx: Tx, candidateId: string) {
  const row = await get<Roster>(tx, 'roster', candidateId);
  if (!row?.data.active) throw new HttpError(409, 'No active exam assignment');
  return row.data;
}

async function acceptSheet(tx: Tx, sheet: Sheet) {
  const existing = await get<{ sheetId: string }>(tx, 'accepted', sheet.credential);
  if (existing && existing.data.sheetId !== sheet.id) throw new HttpError(409, 'An accepted sheet already exists for this assignment');
  if (!existing) await insert(tx, 'accepted', sheet.credential, { sheetId: sheet.id });
  await save(tx, 'sheet', sheet.id, { ...sheet, state: 'accepted' });
}

async function settleRefund(id: string, intent: RefundIntent) {
  const existing = await get<Objection>(db, 'objection', id);
  if (existing?.data.status === 'upheld') return existing.data;
  const refund = providerState.parse(await provider('/internal/refunds', { key: 'refund:' + id, amount: 10000 }, intent.requestId));
  if (refund.status !== 'success') throw new HttpError(409, 'Refund is not confirmed');
  return transact(async tx => {
    await lock(tx, 'examination');
    const row = await get<Objection>(tx, 'objection', id);
    if (!row) throw new HttpError(404, 'Objection not found');
    if (row.data.status === 'upheld') return row.data;
    const next = { ...row.data, status: 'upheld' as const, decisionReason: intent.reason };
    await insert(tx, 'refund', id, { amount: 10000 });
    await emit(tx, 'RefundCompleted', id, row.version + 1, intent.requestId, { objectionId: id, amount: 10000 });
    await save(tx, 'objection', id, next);
    await save(tx, 'refund-intent', id, { ...intent, completed: true });
    return next;
  });
}

export async function reconcileNextRefund() {
  const rows = await db.$queryRaw<Array<{ id: string; data: RefundIntent }>>`
    SELECT id, data FROM "Record" WHERE namespace = 'refund-intent' AND data->>'completed' = 'false'
    AND (data->>'nextCheck')::bigint <= (extract(epoch from clock_timestamp()) * 1000)::bigint
    ORDER BY (data->>'nextCheck')::bigint, id LIMIT 1
  `;
  const row = rows[0];
  if (!row) return false;
  try {
    await settleRefund(row.id, row.data);
  } catch {
    await transact(async tx => {
      await lock(tx, 'examination');
      const intent = await get<RefundIntent>(tx, 'refund-intent', row.id);
      if (intent && !intent.data.completed) await save(tx, 'refund-intent', row.id, { ...intent.data, nextCheck: Date.now() + 8000 });
    });
  }
  return true;
}

async function verifyScoringRun(tx: Tx, id: string) {
  const run = await get<{ runId: string; keyVersion: number; generation: number }>(tx, 'pointer', 'run');
  const key = await get<{ version: number }>(tx, 'pointer', 'key');
  const generation = (await get(tx, 'generation', 'inputs'))?.version ?? 0;
  if (run?.data.runId !== id || run.data.keyVersion !== key?.data.version || run.data.generation !== generation) {
    throw new HttpError(409, 'Scoring run is no longer current');
  }
}

export function registerExamination(app: Express) {
  app.put('/attendance/:candidateId', async (req, res) => {
    actor(req, 'scanner', 'board');
    const candidateId = z.uuid().parse(req.params.candidateId);
    const input = z.object({ present: z.boolean(), revision: z.number().int().positive(), credential: z.uuid() }).parse(req.body);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const assigned = await currentRoster(tx, candidateId);
      if (assigned.credential !== input.credential) throw new HttpError(409, 'Assignment has changed');
      const existing = await get<Attendance>(tx, 'attendance', candidateId);
      if (existing?.data.credential === input.credential && existing.data.revision >= input.revision) return existing.data;
      if (!input.present && await get(tx, 'accepted', input.credential)) {
        throw new HttpError(409, 'Accepted sheet conflicts with an absence record');
      }
      await save(tx, 'attendance', candidateId, input);
      await emit(tx, 'AttendanceRecorded', candidateId, input.revision, correlation(req), { candidateId, present: input.present });
      return input;
    });
    res.json(result);
  });

  app.post('/sheets', async (req, res) => {
    actor(req, 'scanner');
    const input = z.object({ candidateId: z.uuid(), credential: z.uuid(), image: imageInput, answers: answersInput, readable: z.boolean() }).parse(req.body);
    const bytes = Buffer.from(input.image.data, 'base64');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const identity = input.credential + ':' + digest;
    const imageKey = 'sheets/' + input.credential + '/' + digest;
    await putObject(imageKey, bytes, input.image.mime);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const previous = await get<{ id: string }>(tx, 'scan-digest', identity);
      if (previous) return (await get<Sheet>(tx, 'sheet', previous.data.id))?.data;
      const assignment = await currentRoster(tx, input.candidateId);
      if (assignment.credential !== input.credential) throw new HttpError(409, 'Assignment has changed');
      const attendance = (await get<Attendance>(tx, 'attendance', input.candidateId))?.data;
      const accept = input.readable && attendance?.credential === input.credential && attendance.present &&
        !await get(tx, 'accepted', input.credential);
      const sheet: Sheet = {
        id: randomUUID(), candidateId: input.candidateId, credential: input.credential, imageKey,
        mime: input.image.mime, answers: input.answers, state: accept ? 'accepted' : 'review',
      };
      await insert(tx, 'sheet', sheet.id, sheet);
      if (accept) await insert(tx, 'accepted', input.credential, { sheetId: sheet.id });
      await insert(tx, 'scan-digest', identity, { id: sheet.id });
      await emit(tx, 'SheetUploaded', sheet.id, 1, correlation(req), { candidateId: input.candidateId, sheetId: sheet.id, imageKey });
      return sheet;
    });
    res.status(201).json(result);
  });

  app.get('/review', async (req, res) => {
    actor(req, 'reviewer', 'board');
    res.json((await all<Sheet>(db, 'sheet')).map(row => row.data).filter(sheet => sheet.state === 'review'));
  });
  app.put('/sheets/:sheetId/review', async (req, res) => {
    actor(req, 'reviewer');
    const sheetId = z.uuid().parse(req.params.sheetId);
    const input = z.object({
      decision: z.enum(['accepted', 'rejected']), reason: z.string().trim().min(3).max(500), answers: answersInput.optional(),
    }).parse(req.body);
    const sheet = await transact(async tx => {
      await lock(tx, 'examination');
      const row = await get<Sheet>(tx, 'sheet', sheetId);
      if (!row) throw new HttpError(404, 'Sheet not found');
      if (row.data.state !== 'review') throw new HttpError(409, 'Sheet has already been reviewed');
      const next = { ...row.data, state: input.decision, reason: input.reason, answers: input.answers ?? row.data.answers };
      if (input.decision === 'accepted') {
        const roster = await currentRoster(tx, next.candidateId);
        const attendance = (await get<Attendance>(tx, 'attendance', next.candidateId))?.data;
        if (!attendance?.present || roster.credential !== next.credential || attendance.credential !== next.credential) {
          throw new HttpError(409, 'Matching attendance must confirm that the candidate sat the exam');
        }
        await acceptSheet(tx, next);
      } else await save(tx, 'sheet', sheetId, next);
      return next;
    });
    res.json(sheet);
  });
  app.put('/missing/:candidateId', async (req, res) => {
    actor(req, 'board');
    const candidateId = z.uuid().parse(req.params.candidateId);
    const input = z.object({ reason: z.string().trim().min(10).max(500) }).parse(req.body);
    await transact(async tx => {
      await lock(tx, 'examination');
      const roster = await currentRoster(tx, candidateId);
      if (await get(tx, 'accepted', roster.credential)) throw new HttpError(409, 'An accepted sheet exists');
      await save(tx, 'missing', roster.credential, input);
    });
    res.json({ resolved: true });
  });
  app.get('/sheets/:sheetId/image', async (req, res) => {
    const user = actor(req, 'candidate', 'reviewer', 'board');
    const sheet = (await get<Sheet>(db, 'sheet', z.uuid().parse(req.params.sheetId)))?.data;
    if (!sheet || (user.role === 'candidate' && sheet.candidateId !== user.id)) throw new HttpError(404, 'Sheet not found');
    res.type(sheet.mime);
    await pipeline(await getObject(sheet.imageKey), res);
  });

  app.post('/keys', async (req, res) => {
    actor(req, 'expert', 'board');
    const input = keyInput.parse(req.body);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      if (input.final && (await all<Objection>(tx, 'objection')).some(row => row.data.status === 'paid')) {
        throw new HttpError(409, 'Resolve all paid objections before finalising the key');
      }
      const head = await get<{ version: number }>(tx, 'pointer', 'key');
      const version = (head?.data.version ?? 0) + 1;
      await insert(tx, 'key', String(version), input);
      await save(tx, 'pointer', 'key', { version });
      await emit(tx, 'AnswerKeyPublished', 'answer-key', version, correlation(req), { keyVersion: version });
      return { version, ...input };
    });
    res.status(201).json(result);
  });
  app.get('/keys/current', async (req, res) => {
    actor(req, 'candidate', 'expert', 'board');
    const head = await get<{ version: number }>(db, 'pointer', 'key');
    if (!head) throw new HttpError(404, 'No published key');
    res.json({ version: head.data.version, ...(await get<Key>(db, 'key', String(head.data.version)))?.data });
  });

  app.post('/objections', async (req, res) => {
    const user = actor(req, 'candidate');
    const input = z.object({ question: z.number().int().min(1).max(150), reason: z.string().trim().min(3).max(500) }).parse(req.body);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const assigned = await currentRoster(tx, user.id);
      const head = await get<{ version: number }>(tx, 'pointer', 'key');
      const key = head && (await get<Key>(tx, 'key', String(head.data.version)))?.data;
      if (!head || !key || key.final || !key.papers[assigned.shift]?.[input.question - 1]) throw new HttpError(409, 'No open objection window for that question');
      const logicalId = [user.id, head.data.version, input.question].join(':');
      const existing = await get<{ id: string }>(tx, 'objection-key', logicalId);
      if (existing) return existing.data.id;
      const id = randomUUID();
      const objection: Objection = { candidateId: user.id, shift: assigned.shift, keyVersion: head.data.version, status: 'unpaid', ...input };
      await insert(tx, 'objection', id, objection);
      await insert(tx, 'objection-key', logicalId, { id });
      await emit(tx, 'ObjectionSubmitted', id, 1, correlation(req), { candidateId: user.id, question: input.question });
      return id;
    });
    res.status(201).json({ id: result });
  });
  app.post('/objections/:id/pay', async (req, res) => {
    const user = actor(req, 'candidate');
    const id = z.uuid().parse(req.params.id);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const row = await get<Objection>(tx, 'objection', id);
      if (!row || row.data.candidateId !== user.id) throw new HttpError(404, 'Objection not found');
      if (row.data.status !== 'unpaid') return row.data;
      const head = await get<{ version: number }>(tx, 'pointer', 'key');
      const answerKey = head && (await get<Key>(tx, 'key', String(head.data.version)))?.data;
      if (answerKey?.final || head?.data.version !== row.data.keyVersion) throw new HttpError(409, 'The objection window has closed');
      const payment = providerState.parse(await provider('/internal/charges', { key: 'objection:' + id, amount: 10000 }, correlation(req)));
      if (payment.status !== 'success') throw new HttpError(409, 'Objection payment is not confirmed');
      const next = { ...row.data, status: 'paid' as const };
      await save(tx, 'objection', id, next);
      await insert(tx, 'objection-charge', id, { amount: 10000 });
      return next;
    });
    res.json(result);
  });
  app.post('/objections/:id/resolve', async (req, res) => {
    actor(req, 'expert');
    const id = z.uuid().parse(req.params.id);
    const input = z.object({ upheld: z.boolean(), reason: z.string().trim().min(3).max(500) }).parse(req.body);
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const row = await get<Objection>(tx, 'objection', id);
      if (!row) throw new HttpError(404, 'Objection not found');
      if (row.data.status === 'upheld' || row.data.status === 'rejected') return row.data;
      if (row.data.status !== 'paid') throw new HttpError(409, 'Objection has not been paid');
      const pending = await get<RefundIntent>(tx, 'refund-intent', id);
      if (pending && !input.upheld) throw new HttpError(409, 'An upheld decision is awaiting refund settlement');
      if (input.upheld) {
        if (pending) return pending.data;
        const intent: RefundIntent = {
          requestId: correlation(req), reason: input.reason, nextCheck: Date.now() + 4000, completed: false,
        };
        await insert(tx, 'refund-intent', id, intent);
        return intent;
      }
      const next = { ...row.data, status: 'rejected' as const, decisionReason: input.reason };
      await save(tx, 'objection', id, next);
      return next;
    });
    res.json('nextCheck' in result ? await settleRefund(id, result) : result);
  });

  app.post('/score', async (req, res) => {
    actor(req, 'board');
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const head = await get<{ version: number }>(tx, 'pointer', 'key');
      const key = head && (await get<Key>(tx, 'key', String(head.data.version)))?.data;
      if (!key?.final || !head) throw new HttpError(409, 'A final answer key is required');
      const keyVersion = head.data.version;
      if (await get(tx, 'publication-lock', 'active')) throw new HttpError(409, 'A result publication is in progress');
      const generation = (await get(tx, 'generation', 'inputs'))?.version ?? 0;
      const roster = (await all<Roster>(tx, 'roster')).filter(row => row.data.active);
      if (!roster.length) throw new HttpError(409, 'No active roster');
      const activeCredentials = new Set(roster.map(row => row.data.credential));
      const pending = (await all<Sheet>(tx, 'sheet')).some(row => row.data.state === 'review' && activeCredentials.has(row.data.credential));
      if (pending) throw new HttpError(409, 'Required sheets are awaiting review');
      const unscored = [];
      const fingerprint = [];
      for (const { id, data } of roster) {
        const attendance = (await get<Attendance>(tx, 'attendance', id))?.data;
        if (!attendance || attendance.credential !== data.credential) throw new HttpError(409, 'Attendance is incomplete');
        fingerprint.push({ id, credential: data.credential, attendance });
        if (!attendance.present) continue;
        const selected = await get<{ sheetId: string }>(tx, 'accepted', data.credential);
        if (!selected && await get(tx, 'missing', data.credential)) continue;
        const sheet = selected && (await get<Sheet>(tx, 'sheet', selected.data.sheetId))?.data;
        const paper = key.papers[data.shift];
        if (!sheet || sheet.state !== 'accepted') throw new HttpError(409, 'Required sheets are unresolved');
        if (!paper || paper.length !== sheet.answers.length) throw new HttpError(409, 'Sheet and final key length differ');
        unscored.push({
          candidateId: id, dob: data.dob, shift: data.shift, sheetId: sheet.id,
          imageKey: sheet.imageKey, keyVersion, ...rawScore(sheet.answers, paper),
        });
      }
      const identity = createHash('sha256').update(JSON.stringify({ keyVersion, fingerprint, unscored })).digest('hex');
      const previous = await get<{ runId: string }>(tx, 'run-digest', identity);
      if (previous) {
        await save(tx, 'pointer', 'run', { runId: previous.data.runId, keyVersion, generation });
        return (await get(tx, 'run', previous.data.runId))?.data;
      }
      const overall = population(unscored.map(score => score.rawQuarters));
      const shiftInputs = new Map<string, number[]>();
      for (const score of unscored) {
        const values = shiftInputs.get(score.shift) ?? [];
        values.push(score.rawQuarters);
        shiftInputs.set(score.shift, values);
      }
      const shifts = new Map([...shiftInputs].map(([shift, values]) => [shift, population(values)]));
      const runId = randomUUID();
      const marks = unscored.map(({ shift, ...score }) => {
        const statistics = shifts.get(shift);
        if (!statistics) throw new Error('Shift statistics missing');
        return { ...score, normalCents: normaliseCents(score.rawQuarters, statistics, overall) };
      });
      const expected = roster.length;
      const run = { runId, keyVersion, expected, resolved: expected, marks, candidates: roster.map(row => row.id) };
      await tx.score.createMany({ data: marks.map(({ dob: _dob, ...mark }) => ({ ...mark, runId })) });
      await insert(tx, 'run', runId, run);
      await insert(tx, 'normalisation', runId, { overall, shifts: Object.fromEntries(shifts), fingerprint });
      await insert(tx, 'run-digest', identity, { runId });
      await save(tx, 'pointer', 'run', { runId, keyVersion, generation });
      await emit(tx, 'ResultSnapshotPrepared', runId, 1, correlation(req), run);
      return run;
    });
    res.status(201).json(result);
  });

  app.get('/internal/final-run/:id', async (req, res) => {
    internal(req);
    const id = z.uuid().parse(req.params.id);
    await transact(async tx => {
      await lock(tx, 'examination');
      await verifyScoringRun(tx, id);
    });
    res.json({ valid: true });
  });
  app.post('/internal/final-run/:id/seal', async (req, res) => {
    internal(req);
    const id = z.uuid().parse(req.params.id);
    await transact(async tx => {
      await lock(tx, 'examination');
      await verifyScoringRun(tx, id);
      const current = await get<{ runId: string }>(tx, 'publication-lock', 'active');
      if (current && current.data.runId !== id) throw new HttpError(409, 'Another scoring run is sealed');
      if (!current) await insert(tx, 'publication-lock', 'active', { runId: id });
    });
    res.json({ sealed: true });
  });
  app.post('/internal/final-run/:id/close', async (req, res) => {
    internal(req);
    const id = z.uuid().parse(req.params.id);
    await transact(async tx => {
      await lock(tx, 'examination');
      const current = await get<{ runId: string }>(tx, 'publication-lock', 'active');
      if (current?.data.runId === id) {
        await tx.record.delete({ where: { namespace_id: { namespace: 'publication-lock', id: 'active' } } });
      }
    });
    res.json({ closed: true });
  });

  app.get('/audit', async (req, res) => {
    actor(req, 'board');
    const [scores, refunds, objections] = await Promise.all([db.score.findMany(), all(db, 'refund'), all<Objection>(db, 'objection')]);
    const unique = new Set(scores.map(row => row.sheetId + ':' + row.runId));
    const upheld = objections.filter(row => row.data.status === 'upheld');
    const refundIds = new Set(refunds.map(row => row.id));
    const sheets = new Map((await all<Sheet>(db, 'sheet')).map(row => [row.id, row.data]));
    const versions = new Set((await all(db, 'key')).map(row => Number(row.id)));
    const runs = new Set((await all(db, 'normalisation')).map(row => row.id));
    res.json({ checks: {
      I1_refunds: refunds.length === upheld.length && upheld.every(row => refundIds.has(row.id)),
      I4: unique.size === scores.length,
      I5: scores.every(value => sheets.get(value.sheetId)?.imageKey === value.imageKey && versions.has(value.keyVersion) && runs.has(value.runId)),
    }, scores: scores.length, refunds: refunds.length, sheets: sheets.size });
  });
}
