import fc from 'fast-check';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { call, login } from '../../scripts/client.mjs';
import { uploadBatch } from '../../simulators/scanning-hub.mjs';

type Fixture = { correlationId: string; sheets: Array<{ candidateId: string; credential: string; answers: (string | null)[]; readable: boolean; image: { mime: string; data: string } }>; canonicalSheetIds: string[]; sheetEventId: string };
let fixture: Fixture;
let board: { token: string };
let scanner: { token: string };

beforeAll(async () => {
  const path = process.env.I4_FIXTURE ?? 'reports/assessment/scanning-hub-fixture.json';
  fixture = JSON.parse(await readFile(path, 'utf8')) as Fixture;
  board = await login('board');
  scanner = await login('scanner');
  expect(fixture.sheets.length).toBeGreaterThan(0);
  expect(fixture.canonicalSheetIds).toHaveLength(fixture.sheets.length);
  expect(fixture.sheetEventId).toMatch(/^[0-9a-f-]{36}$/i);
}, 30_000);

const headers = (correlationId = fixture.correlationId) => ({ 'x-correlation-id': correlationId });
const audit = () => call('/api/examination/audit', { token: board.token });
const repeatManifest = async (batchId: string, digest: string, length: number) =>
  call('/api/examination/scans/batches/' + batchId, { token: scanner.token, method: 'POST', status: 201, body: { digest, length }, headers: headers() });

it('preserves canonical accepted sheets and one score per scoring version through generated live retries', async () => {
  const initial = await audit() as { sheets: number; scores: number; checks: { I4: boolean } };
  expect(initial.checks.I4).toBe(true);
  const baselineScore = await call('/api/examination/score', { token: board.token, method: 'POST', status: 201, headers: headers() }) as { runId: string; marks: Array<{ candidateId: string; sheetId: string }> };
  const scoresAfterBaseline = (await audit() as { scores: number }).scores;
  const baselineMarks = new Map(baselineScore.marks.map(mark => [mark.candidateId, mark.sheetId]));
  for (const [index, sheet] of fixture.sheets.entries()) expect(baselineMarks.get(sheet.candidateId)).toBe(fixture.canonicalSheetIds[index]);

  const actions = fc.array(fc.record({
    action: fc.constantFrom('same-manifest', 'repeat-chunk', 'repeat-complete', 'duplicate-batch', 'duplicate-event', 'repeat-score'),
    interruptAt: fc.integer({ min: 0, max: 300 }),
  }), { minLength: 5, maxLength: 10 });
  const seed = Number(process.env.I4_SEED ?? 20261221);
  let sequences = 0;
  const generatedActions: string[][] = [];
  await fc.assert(fc.asyncProperty(actions, async sequence => {
    sequences++;
    generatedActions.push(sequence.map(action => action.action + '@' + action.interruptAt));
    const primary = randomUUID();
    const uploaded = await uploadBatch({ token: scanner.token, sheets: fixture.sheets, batchId: primary,
      chunkBytes: 4096, interruptAt: sequence[0]?.interruptAt ?? 100, correlationId: fixture.correlationId });
    expect(uploaded.interrupted).toBe(true);
    expect(uploaded.sheets.map(sheet => sheet.id)).toEqual(fixture.canonicalSheetIds);
    const payload = Buffer.from(JSON.stringify(fixture.sheets));
    const digest = uploaded.digest;
    const firstChunk = payload.subarray(0, Math.min(4096, payload.length));
    for (const action of sequence) {
      if (action.action === 'same-manifest') {
        const response = await repeatManifest(primary, digest, payload.length) as { offset: number; complete: boolean; correlationId: string };
        expect(response).toEqual({ offset: payload.length, complete: true, correlationId: fixture.correlationId });
      } else if (action.action === 'repeat-chunk') {
        const response = await call('/api/examination/scans/batches/' + primary + '/chunk', {
          token: scanner.token, method: 'PUT', body: { offset: 0, bytes: firstChunk.toString('base64') }, headers: headers(),
        }) as { offset: number };
        expect(response.offset).toBe(payload.length);
      } else if (action.action === 'repeat-complete') {
        const response = await call('/api/examination/scans/batches/' + primary + '/complete', { token: scanner.token, method: 'POST', headers: headers() }) as { sheets: Array<{ id: string }> };
        expect(response.sheets.map(sheet => sheet.id)).toEqual(fixture.canonicalSheetIds);
      } else if (action.action === 'duplicate-batch') {
        const duplicate = await uploadBatch({ token: scanner.token, sheets: fixture.sheets, chunkBytes: 4096,
          interruptAt: action.interruptAt, correlationId: fixture.correlationId });
        expect(duplicate.sheets.map(sheet => sheet.id)).toEqual(fixture.canonicalSheetIds);
      } else if (action.action === 'duplicate-event') {
        await call('/api/examination/events/replay/' + fixture.sheetEventId, { token: board.token, method: 'POST', status: 202, headers: headers() });
      } else {
        const run = await call('/api/examination/score', { token: board.token, method: 'POST', status: 201, headers: headers() }) as typeof baselineScore;
        expect(run.runId).toBe(baselineScore.runId);
        expect(run.marks.map(mark => [mark.candidateId, mark.sheetId])).toEqual(baselineScore.marks.map(mark => [mark.candidateId, mark.sheetId]));
      }
      const current = await audit() as { sheets: number; scores: number; checks: { I4: boolean } };
      expect(current.checks.I4).toBe(true);
      expect(current.sheets).toBe(initial.sheets);
      expect(current.scores).toBe(scoresAfterBaseline);
    }
  }), { seed, numRuns: 8, endOnFailure: true });
  const final = await audit() as { sheets: number; scores: number; checks: { I4: boolean } };
  expect(final).toMatchObject({ sheets: initial.sheets, scores: scoresAfterBaseline, checks: { I4: true } });
  const evidence = { status: 'PASS', seed, runs: sequences, generatedActions, candidates: fixture.sheets.map(sheet => sheet.candidateId),
    canonicalSheetIds: fixture.canonicalSheetIds, scoringRunId: baselineScore.runId, sheets: final.sheets, scoreRows: final.scores };
  const directory = resolve(process.env.EVIDENCE_DIR ?? 'reports/assessment');
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, 'i4-property.json'), JSON.stringify(evidence, null, 2) + '\n');
}, 240_000);
