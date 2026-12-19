import { createHash, randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { payloads } from '../../packages/contracts/events.js';
import { all, db, emit, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { normaliseCents, population, questionQuarters, rawScore, type Question } from './scoring.js';

const instance = randomUUID();
type Roster = z.infer<typeof payloads.SeatAllocated> & { active: boolean };
type Attendance = { present: boolean; revision: number; credential: string };
type Source = { id: string; credential: string; answers: (string | null)[]; imageKey: string; state: string };
type Input = { candidateId: string; dob: string; shift: string; sheetId: string; imageKey: string; answers: (string | null)[] };
type Raw = Omit<Input, 'answers'> & { rawQuarters: number; wrong: number; questionQuarters: number[] };
type Plan = {
  identity: string; keyVersion: number; generation: number; key: Record<string, Question[]>;
  cohort: string[]; sheets: Input[]; fingerprint: unknown[]; normalisation: 'standard' | 'raw';
  blockers: string[];
};
type Job = { plan: Plan; sheetCount: number; cursor: number; correlationId: string;
  status: 'queued' | 'complete' | 'stale'; preview?: boolean; crashAfter?: number; crashedBy?: string; worker?: string; runId?: string };

async function planScoring(tx: Tx, normalisation: Plan['normalisation'], preview = false): Promise<Plan> {
  const head = await get<{ version: number }>(tx, 'pointer', 'key');
  const key = head && (await get<{ final: boolean; papers: Record<string, Question[]> }>(tx, 'key', String(head.data.version)))?.data;
  if (!key?.final || !head) throw new HttpError(409, 'A final answer key is required');
  if (await get(tx, 'publication-lock', 'active')) throw new HttpError(409, 'A result publication is in progress');
  const generation = (await get(tx, 'generation', 'inputs'))?.version ?? 0;
  const [allRoster, scans, assignments, attendanceRows, missing] = await Promise.all([
    all<Roster>(tx, 'roster'), all<Source>(tx, 'sheet'), all<{ sheetId: string }>(tx, 'accepted'),
    all<Attendance>(tx, 'attendance'), all(tx, 'missing'),
  ]);
  const roster = allRoster.filter(row => row.data.active);
  if (!roster.length) throw new HttpError(409, 'No active roster');
  const review = new Set(scans.filter(row => row.data.state === 'review' || row.data.state === 'quarantine').map(row => row.data.credential));
  const attendance = new Map(attendanceRows.map(row => [row.id, row.data]));
  const accepted = new Map(assignments.map(row => [row.id, row.data.sheetId]));
  const byId = new Map(scans.map(row => [row.id, row.data]));
  const excused = new Set(missing.map(row => row.id));
  const sheets: Input[] = [];
  const fingerprint = [];
  const blockers: string[] = [];
  for (const { id, data } of roster) {
    const record = attendance.get(id);
    const sheet = byId.get(accepted.get(data.credential) ?? '');
    fingerprint.push({ id, credential: data.credential, attendance: record });
    if (!record || record.credential !== data.credential) blockers.push('Attendance is incomplete');
    else if (review.has(data.credential)) blockers.push('Required sheets are awaiting review');
    else if (!record.present || (!sheet && excused.has(data.credential))) continue;
    else if (!sheet || sheet.state !== 'accepted') blockers.push('Required sheets are unresolved');
    else if (key.papers[data.shift]?.length !== sheet.answers.length) blockers.push('Sheet and final key length differ');
    else sheets.push({ candidateId: id, dob: data.dob, shift: data.shift, sheetId: sheet.id, imageKey: sheet.imageKey, answers: sheet.answers });
  }
  if (!preview && blockers[0]) throw new HttpError(409, blockers[0]);
  const keyVersion = head.data.version;
  const identity = createHash('sha256').update(JSON.stringify({ keyVersion, fingerprint, sheets, normalisation })).digest('hex');
  return { identity, keyVersion, generation, key: key.papers, cohort: roster.map(row => row.id), sheets, fingerprint, normalisation, blockers };
}

function scoreOne({ answers, ...sheet }: Input, key: Plan['key']): Raw {
  const paper = key[sheet.shift]!;
  return { ...sheet, ...rawScore(answers, paper), questionQuarters: questionQuarters(answers, paper) };
}

async function finish(tx: Tx, plan: Plan, raw: Raw[], requestId: string) {
  const previous = await get<{ runId: string }>(tx, 'run-digest', plan.identity);
  const { keyVersion, generation } = plan;
  if (previous) {
    await save(tx, 'pointer', 'run', { runId: previous.data.runId, keyVersion, generation });
    return (await get<{ runId: string }>(tx, 'run', previous.data.runId))!.data;
  }
  const overall = population(raw.map(score => score.rawQuarters));
  const shiftInputs = new Map<string, number[]>();
  for (const score of raw) {
    const values = shiftInputs.get(score.shift) ?? [];
    values.push(score.rawQuarters);
    shiftInputs.set(score.shift, values);
  }
  const shifts = new Map([...shiftInputs].map(([shift, values]) => [shift, population(values)]));
  const runId = randomUUID();
  const marks = raw.map(({ shift, ...score }) => ({
    ...score, keyVersion,
    normalCents: plan.normalisation === 'standard' ? normaliseCents(score.rawQuarters, shifts.get(shift)!, overall) : score.rawQuarters * 25,
  }));
  const expected = plan.cohort.length;
  const run = { runId, keyVersion, expected, resolved: expected, marks, candidates: plan.cohort };
  await tx.score.createMany({ data: marks.map(({ dob: _dob, questionQuarters: _questions, ...mark }) => ({ ...mark, runId })) });
  await insert(tx, 'run', runId, run);
  await insert(tx, 'normalisation', runId, { kind: plan.normalisation, overall, shifts: Object.fromEntries(shifts), fingerprint: plan.fingerprint });
  await insert(tx, 'run-digest', plan.identity, { runId });
  await save(tx, 'pointer', 'run', { runId, keyVersion, generation });
  await emit(tx, 'ResultSnapshotPrepared', runId, 1, requestId, run);
  return run;
}

export async function scoreNext() {
  const work = await transact(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; data: Job }>>`
      SELECT id, data FROM "Record" WHERE namespace = 'scoring-job' AND data->>'status' = 'queued'
      ORDER BY "updatedAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    const row = rows[0];
    if (!row) return null;
    const job = row.data;
    const sheet = job.plan.sheets[job.cursor];
    if (sheet) {
      await insert(tx, 'scoring-work:' + row.id, String(job.cursor).padStart(8, '0'), scoreOne(sheet, job.plan.key));
      const cursor = job.cursor + 1;
      const crash = job.crashAfter === cursor && !job.crashedBy && cursor < job.sheetCount;
      await save(tx, 'scoring-job', row.id, { ...job, cursor, worker: instance, ...(crash ? { crashedBy: instance } : {}) });
      return { crash };
    }
    await lock(tx, 'examination');
    const generation = (await get(tx, 'generation', 'inputs'))?.version ?? 0;
    if (generation !== job.plan.generation) {
      await save(tx, 'scoring-job', row.id, { ...job, status: 'stale' });
      return { crash: false };
    }
    if (await get(tx, 'publication-lock', 'active')) return null;
    const raw = (await all<Raw>(tx, 'scoring-work:' + row.id)).map(row => row.data);
    if (job.preview) {
      await save(tx, 'scoring-job', row.id, { ...job, status: 'complete', worker: instance });
      return { crash: false };
    }
    const run = await finish(tx, job.plan, raw, job.correlationId);
    await save(tx, 'scoring-job', row.id, { ...job, status: 'complete', runId: run.runId, worker: instance });
    return { crash: false };
  });
  if (work?.crash) process.kill(process.pid, 'SIGKILL');
  return Boolean(work);
}

export function registerScoring(app: Express) {
  app.post('/score', async (req, res) => {
    actor(req, 'board');
    const result = await transact(async tx => {
      await lock(tx, 'examination');
      const plan = await planScoring(tx, 'standard');
      return finish(tx, plan, plan.sheets.map(sheet => scoreOne(sheet, plan.key)), correlation(req));
    });
    res.status(201).json(result);
  });
  app.post('/scoring-jobs', async (req, res) => {
    actor(req, 'board');
    const input = z.object({
      crashAfter: z.number().int().positive().optional(),
      preview: z.boolean().default(false), normalisation: z.enum(['standard', 'raw']).default('standard'),
    }).parse(req.body ?? {});
    if ((input.crashAfter || input.normalisation === 'raw') && !config.ASSESSMENT_MODE) throw new HttpError(400, 'Assessment setting disabled');
    const id = randomUUID();
    await transact(async tx => {
      await lock(tx, 'examination');
      const plan = await planScoring(tx, input.normalisation, input.preview);
      if (input.crashAfter && input.crashAfter >= plan.sheets.length) throw new HttpError(400, 'Fault must occur before all sheets are scored');
      await insert(tx, 'scoring-job', id, { plan, cursor: 0, sheetCount: plan.sheets.length, correlationId: correlation(req),
        status: 'queued', preview: input.preview, crashAfter: input.crashAfter });
    });
    res.status(202).json({ id });
  });
  app.get('/scoring-jobs/:id', async (req, res) => {
    actor(req, 'board');
    const row = await get<Job>(db, 'scoring-job', z.uuid().parse(req.params.id));
    if (!row) throw new HttpError(404, 'Scoring job not found');
    const { plan, ...job } = row.data;
    res.json({ ...job, blockers: plan.blockers, run: job.runId ? (await get(db, 'run', job.runId))?.data : undefined });
  });
}
