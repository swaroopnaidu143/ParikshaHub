import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { call, eventually, login, register } from '../scripts/client.mjs';

const started = performance.now();
function pass(name) { console.log('PASS ' + name); }
const get = (path, token, status) => call('/api/' + path, { token, status });
const post = (path, token, body, status, method = 'POST') => call('/api/' + path, { token, method, body, status });
const ready = await call('/readyz');
assert.equal(ready.service, 'gateway');
const [board, finance, scanner, expert, reviewer, department] = await Promise.all(
  ['board', 'finance', 'scanner', 'expert', 'reviewer', 'department'].map(login),
);
const suffix = randomUUID().slice(0, 8);
const email = 'workflow-' + suffix + '@demo.pariksha.test';
const [candidate, outsider] = await Promise.all([register(email), register('outsider-' + suffix + '@demo.pariksha.test')]);
const id = candidate.user.id;
const image = { mime: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4AWP8DwQMQMDEAAUAPfgEADYYS7QAAAAASUVORK5CYII=' };
await post('application/applications', candidate.token, { dob: '1998-05-17', preferences: ['Test-' + suffix, 'North', 'South'], requirements: ['accessible'] }, 201);
await post('application/photos', candidate.token, image, 201);
await get('application/photos/' + id, candidate.token);
await get('application/photos/' + id, outsider.token, 404);
await get('application/applications/' + id, outsider.token, 404);
await get('application/photos/' + id, undefined, 401);
await get('simulator/INTERNAL/charges/exam:' + id, outsider.token, 404);
const forged = await call('/api/application/applications/' + id, { headers: { 'x-actor-role': 'board', 'x-actor-id': id }, status: 401 });
assert.equal(forged.error, 'Authentication required');
pass('Application, private photograph and cross-candidate protection');

const setFault = (kind, mode) => post('simulator/faults/' + kind, finance.token, { mode }, 200, 'PUT');
try {
  await setFault('charge', 'commit-timeout');
  await post('application/payment', candidate.token, undefined, 503);
  const callbackId = randomUUID();
  await call('/api/application/payment/callback', { method: 'POST', status: 401,
    body: { eventId: callbackId, key: 'exam:' + id, status: 'success', amount: 50000 } });
  const callbacks = await Promise.all(Array.from({ length: 4 }, () =>
    post('simulator/callback/' + id, finance.token, { eventId: callbackId, status: 'failure' })));
  assert(callbacks.every(value => value.status === 'success' && value.disagreement));
  const duplicate = await Promise.all(Array.from({ length: 6 }, () => post('application/payment', candidate.token)));
  assert(duplicate.every(value => value.status === 'success'));
  pass('Committed charge with lost response, conflicting and duplicate callbacks, and concurrent requests');
} finally {
  await setFault('charge', 'success');
}

const deferred = await register('deferred-' + suffix + '@demo.pariksha.test');
const waive = await register('waiver-' + suffix + '@demo.pariksha.test');
const limited = ['Test-' + suffix, 'Unavailable-' + suffix, 'Full-' + suffix];
for (const [session, waiverRequested, requirement] of [[deferred, false, 'accessible'], [waive, true, 'scribe']]) {
  await post('application/applications', session.token, { dob: '1998-05-17', preferences: limited, requirements: [requirement], waiverRequested }, 201);
}
try {
  await setFault('charge', 'pending');
  assert.equal((await post('application/payment', deferred.token)).status, 'pending');
  await post('simulator/charges/' + deferred.user.id + '/status', finance.token, { status: 'success' }, 200, 'PUT');
  await eventually(() => get('application/payment', deferred.token), state => state.status === 'success', 'missing callback reconciliation');
} finally {
  await setFault('charge', 'success');
}
await post('application/applications/' + waive.user.id + '/waiver', finance.token, { evidence: 'Synthetic entitlement verified' });
await post('application/payment', waive.token, undefined, 409);
pass('Background reconciliation without a callback, approved waiver and rejected waiver charge');

const slot = { id: 'test-' + suffix, centre: 'Scenario ' + suffix, shift: 'Day 1 AM', district: 'Test-' + suffix, capacity: 1, features: ['accessible'] };
await post('allocation/slots', board.token, slot, 201);
await Promise.all([id, deferred.user.id, waive.user.id].map(candidateId =>
  eventually(() => get('allocation/eligibility/' + candidateId, board.token), value => value.eligible, 'eligibility projection')));
const runAllocation = async () => {
  const { job } = await post('allocation/allocate', board.token, undefined, 202);
  return eventually(() => get('allocation/jobs/' + job, board.token), value => value.status === 'complete', 'allocation worker');
};
await runAllocation();
const before = await get('allocation/cards/me', candidate.token);
assert.equal(before.centre, slot.centre);
assert.equal((await get('allocation/cards/me', waive.token)).status, 'waitlisted');
assert.equal((await get('allocation/cards/me', deferred.token)).status, 'waitlisted');
const code = await call('/credential-code/card/' + before.credential);
assert.equal(Buffer.from(code).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
await runAllocation();
assert.deepEqual(await get('allocation/cards/me', candidate.token), before);
await post('allocation/centres/cancel', board.token, { centre: slot.centre });
const after = await get('allocation/cards/me', candidate.token);
assert.equal(after.status, 'active');
assert.equal(after.cardVersion, before.cardVersion + 1);
await get('allocation/cards/verify/' + before.credential, undefined, 404);
await eventually(async () => {
  const card = await get('allocation/cards/me', candidate.token);
  try { return await get('allocation/cards/verify/' + (card.verificationCredential ?? card.credential)); }
  catch (error) { if (error.actual === 404) return null; throw error; }
}, verification => verification?.valid, 'replacement verification');
const cardPdf = Buffer.from(await get('allocation/cards/me/pdf', candidate.token));
assert.equal(cardPdf.subarray(0, 5).toString(), '%PDF-');
await get('allocation/cards/me/pdf', outsider.token, 404);
if (process.env.ADMIT_CARD_OUTPUT) await writeFile(process.env.ADMIT_CARD_OUTPUT, cardPdf);
pass('Ordered district assignment, capacity and accommodation waitlists, deterministic rerun, relocation and card revocation');

const attendance = { credential: after.credential, present: true, revision: 2 };
await eventually(async () => {
  try { return await post('examination/attendance/' + id, scanner.token, attendance, 200, 'PUT'); }
  catch (error) { if (error.actual === 409) return null; throw error; }
}, value => value?.present, 'exam roster');
assert.deepEqual(await post('examination/attendance/' + id, scanner.token, { ...attendance, present: false, revision: 1 }, 200, 'PUT'), attendance);
const sheetBody = { candidateId: id, credential: after.credential, image, answers: ['A', 'C', null], readable: false };
const uploaded = await Promise.all(Array.from({ length: 4 }, () => post('examination/sheets', scanner.token, sheetBody, 201)));
assert(uploaded.every(value => value.id === uploaded[0].id && value.state === 'review'));
const sheet = uploaded[0];
await get('examination/sheets/' + sheet.id + '/image', outsider.token, 404);
await get('examination/sheets/' + sheet.id + '/image', candidate.token);
const papers = { 'Day 1 AM': [{ accepted: ['A'] }, { accepted: ['C', 'D'] }, { accepted: [], dropped: true }] };
await post('examination/keys', expert.token, { papers, final: false, reason: 'Provisional answers' }, 201);
const objection = await post('examination/objections', candidate.token, { question: 2, reason: 'Multiple answers are valid' }, 201);
await post('examination/objections/' + objection.id + '/pay', candidate.token);
try {
  await setFault('refund', 'commit-timeout');
  const decision = { upheld: true, reason: 'The subject panel confirms two options' };
  await post('examination/objections/' + objection.id + '/resolve', expert.token, decision, 503);
  const resolved = await Promise.all(Array.from({ length: 4 }, () => post('examination/objections/' + objection.id + '/resolve', expert.token, decision)));
  assert(resolved.every(value => value.status === 'upheld'));
} finally {
  await setFault('refund', 'success');
}
await post('examination/keys', expert.token, { papers, final: true, reason: 'Final reviewed key' }, 201);
await post('examination/score', board.token, undefined, 409);
await post('examination/sheets/' + sheet.id + '/review', reviewer.token, { decision: 'accepted', reason: 'Verified scan and response transcription' }, 200, 'PUT');
const run = await post('examination/score', board.token, undefined, 201);
assert.equal((await post('examination/score', board.token, undefined, 201)).runId, run.runId);
const score = run.marks.find(value => value.candidateId === id);
assert.equal(score.rawQuarters, 12);
assert.equal(score.sheetId, sheet.id);
assert.equal(score.keyVersion, run.keyVersion);
pass('Late-order attendance, duplicate uploads, manual review, one refund and score lineage');

const schedule = (runId, reason, vacancies, delay) => eventually(async () => {
  try {
    return await post('results/schedule', board.token, { runId, reason, vacancies, publishAt: new Date(Date.now() + delay).toISOString() }, 202);
  } catch (error) { if (error.actual === 409) return null; throw error; }
}, Boolean, 'results snapshot');
try {
  await setFault('sms', 'silent-drop');
  await setFault('department', 'commit-timeout');
  const scheduled = await schedule(run.runId, 'Initial final results', 900000, 2800);
  const waiting = await get('results/me/history', candidate.token);
  assert(!waiting.some(row => row.release.revision === scheduled.revision));
  const published = await eventually(() => get('results/me/history', candidate.token),
    rows => rows.some(row => row.release.revision === scheduled.revision), 'time-gated publication');
  const original = published.find(row => row.release.revision === scheduled.revision);
  assert(Date.parse(original.release.publishedAt) >= Date.parse(original.release.publishAt));
  assert(original.result.selection);
  await get('results/selections/verify/' + original.result.selection);
  const delivered = await eventually(() => get('notifications/me', candidate.token),
    rows => rows.some(row => row.revision === scheduled.revision && row.status === 'delivered'), 'notification fallback');
  assert.equal(delivered.find(row => row.revision === scheduled.revision).channel, 'whatsapp');
  const dispatches = await eventually(() => get('notifications/departments', department.token),
    rows => rows.some(row => row.revision === scheduled.revision && row.status === 'delivered'), 'department acknowledgement');
  const dispatch = dispatches.find(row => row.revision === scheduled.revision);
  assert.match(dispatch.acknowledgementId, /^[a-f0-9-]{36}$/);
  assert.equal(dispatch.reason, 'Initial final results');
  pass('Timed publication and silent SMS fallback with department acknowledgement');
  const revisedPapers = { 'Day 1 AM': [{ accepted: ['B'] }, { accepted: ['C', 'D'] }, { accepted: [], dropped: true }] };
  await post('examination/keys', expert.token, { papers: revisedPapers, final: true, reason: 'Corrected accepted option' }, 201);
  const correction = await post('examination/score', board.token, undefined, 201);
  assert.notEqual(correction.runId, run.runId);
  const revision = await schedule(correction.runId, 'Question 1 option corrected', 0, 300);
  assert.equal(revision.revision, scheduled.revision + 1);
  const archive = await eventually(() => get('results/me/history', candidate.token),
    rows => rows.some(row => row.release.revision === revision.revision), 'immutable correction');
  assert.deepEqual(archive.find(row => row.release.revision === scheduled.revision), original);
  assert.equal(archive.find(row => row.release.revision === revision.revision).result.selection, null);
  await get('results/selections/verify/' + original.result.selection, undefined, 404);
  await eventually(() => get('notifications/me', candidate.token),
    rows => rows.some(row => row.revision === revision.revision && row.status === 'delivered'), 'revision delivery');
  pass('Numbered correction, immutable history and withdrawn selection verification');
  if (process.env.WALKTHROUGH_FIXTURE) {
    await writeFile(process.env.WALKTHROUGH_FIXTURE, JSON.stringify({
      email, candidateId: id, sheetId: sheet.id, currentRevision: revision.revision,
      oldSelection: original.result.selection, oldCard: before.credential,
    }, null, 2));
  }
} finally {
  await setFault('sms', 'success');
  await setFault('department', 'success');
}
console.log('Completed live workflow in ' + Math.round(performance.now() - started) + ' ms');
