import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { base, call, eventually, login, register } from '../scripts/client.mjs';
import { generatedImage, interruptChunk } from '../simulators/scanning-hub.mjs';

const order = [1,2,4,7,10,3,5,9,11,12,13,16,14,15,17,18,6,8];
const requested = process.argv[2];
const numbers = requested === 'all' ? order : [Number(requested)];
if (numbers.some(number => !order.includes(number))) throw new Error('Supply a scenario number from 1 to 18 or all');
const dir = resolve(process.env.EVIDENCE_DIR ?? 'reports/assessment');
await mkdir(dir, { recursive: true });
let board, finance, scanner, expert, reviewer, dept;
try {
  [board, finance, scanner, expert, reviewer, dept] = await Promise.all(['board','finance','scanner','expert','reviewer','department'].map(login));
  assert.equal((await call('/api/simulator/assessment',{token:board.token})).enabled,true,'Use the isolated assessment Compose override');
} catch (error) {
  for (const number of numbers) {
    await writeFile(resolve(dir,'scenario-' + String(number).padStart(2,'0') + '.json'),
      JSON.stringify({number,status:'FAIL',stage:'runner startup',error:String(error),verifiedAt:new Date().toISOString()},null,2)+'\n');
    console.error('FAIL scenario ' + number + ': ' + error);
  }
  process.exit(1);
}
const get = (route, user = board, status = 200) => call('/api/' + route, { token: user?.token, status });
const send = (route, user, body, status = 200, method = 'POST', headers) =>
  call('/api/' + route, { token: user?.token, body, status, method, headers: { 'x-correlation-id': traceId, ...headers } });

const suffix = (process.env.ASSESSMENT_RUN_ID ?? randomUUID().slice(0, 8)).replace(/[^a-z0-9]/g, '').slice(0, 20);
const traceId = process.env.CORRELATION_ID ?? 'assessment-' + suffix;
const ctx = { people: [], roster: null, sheet: new Map(), revision: 0, publication: undefined, lastRun: undefined, archived: [], traceJobs: [] };
const observed = [];
const id = user => user.user.id;
const wait = (fn, predicate, name) => eventually(fn, predicate, name, 75_000);
const photo = shade => generatedImage(shade);
const fault = (kind, mode) => send('simulator/faults/' + kind, finance, { mode }, 200, 'PUT');
const csv = values => values.sort().join(',');
const papers = changed => {
  const rows = ['A','B','C','D','A'].map(answer => ({ accepted: [answer] }));
  if (changed) ['B','C','D'].forEach((answer, i) => { rows[i] = { accepted: [answer] }; });
  if (changed) rows[3] = { accepted: [], dropped: true };
  return { 'Day 1 AM': rows, 'Day 2 PM': rows };
};
const key = (changed, final = true) => send('examination/keys', expert, {
  papers: papers(changed), final, reason: changed ? 'Three corrected answers and one dropped question' : 'Reviewed answer key',
},201);
async function apply(email, preferences, requirements = ['accessible'], waived = true) {
  const user = await register(email + '-' + suffix + '@demo.pariksha.test');
  await send('application/applications', user, { dob: '1998-05-17', preferences, requirements, waiverRequested: waived }, 201);
  if (waived) {
    await send('application/applications/' + id(user) + '/waiver', finance, { evidence: 'Synthetic eligibility confirmed' });
    await wait(() => get('allocation/eligibility/' + id(user)), row => row.eligible, 'eligible projection');
  }
  return { ...user, email: email + '-' + suffix + '@demo.pariksha.test' };
}
async function allocate() {
  const { job } = await send('allocation/allocate', board, undefined, 202);
  ctx.traceJobs.push({ kind: 'allocation', id: job });
  const completed = await wait(() => get('allocation/jobs/' + job), row => row.status === 'complete', 'allocation');
  assert.equal(completed.correlationId,traceId,'allocation job retains the request trace');
  return completed;
}
async function cards() {
  return Promise.all(ctx.people.map(person => get('allocation/cards/me', person)));
}
async function cohort() {
  if (ctx.roster) return ctx.roster;
  const a = 'A-' + suffix, b = 'B-' + suffix, c = 'C-' + suffix, none = 'No-' + suffix;
  const slots = [
    { id: a, centre: a, district: a, shift: 'Day 1 AM', capacity: 4, features: ['accessible'] },
    { id: b, centre: b, district: b, shift: 'Day 1 AM', capacity: 4, features: ['accessible'] },
    { id: c, centre: c, district: c, shift: 'Day 2 PM', capacity: 4, features: ['accessible'] },
  ];
  for (const slot of slots) await send('allocation/slots', board, slot, 201);
  for (let i = 0; i < 8; i++) ctx.people.push(await apply('fixture-' + i, i < 4 ? [a,b,none] : [c,none,b]));
  ctx.ineligible = await apply('accommodation', [a,b,c], ['scribe']);
  ctx.capacityWait = await apply('capacity', [c,none,'Closed-' + suffix]);
  ctx.centres = { a,b,c };
  await allocate();
  ctx.roster = await cards();
  assert(ctx.roster.every(card => card.status === 'active'));
  return ctx.roster;
}
async function attendance(index, present = true, revision = 1) {
  await cohort();
  const credential = ctx.roster[index].credential;
  return wait(async () => {
    try { return await send('examination/attendance/' + id(ctx.people[index]), scanner, { credential, present, revision }, 200, 'PUT'); }
    catch (error) { if (error.actual === 409) return null; throw error; }
  }, Boolean, 'attendance roster');
}
function sheetInput(index, readable = true, shade = 140) {
  const patterns = [['A','B','C','D','A'],['A','B','C',null,'A'],['A','B','B','D','A'],['A','A','C','D',null],
    ['B','C','D','A','A'],['B','C','C','A','B'],['A','C','D','A','B'],['B',null,'D',null,'A']];
  return { candidateId: id(ctx.people[index]), credential: ctx.roster[index].credential, answers: patterns[index], readable, image: photo(shade) };
}
async function scan(index, readable = true, shade = 140) {
  await attendance(index);
  return send('examination/sheets', scanner, sheetInput(index,readable,shade), 201);
}
async function ensureScans() {
  await cohort();
  for (let i = 0; i < ctx.people.length; i++) {
    const old = ctx.sheet.get(i);
    if (old?.credential === ctx.roster[i].credential) continue;
    const sheet = await scan(i);
    assert.equal(sheet.state, 'accepted');
    ctx.sheet.set(i, sheet);
  }
}
async function score(input = {}) {
  const { id } = await send('examination/scoring-jobs', board, input, 202);
  ctx.traceJobs.push({ kind: 'scoring', id });
  const job = await wait(() => get('examination/scoring-jobs/' + id), job => ['complete','stale'].includes(job.status), 'scoring worker');
  assert.equal(job.status, 'complete');
  assert.equal(job.correlationId,traceId,'scoring worker retains the request trace');
  return job;
}
async function schedule(run, reason, clock = false) {
  const { now } = await get('results/clock');
  const publishAt = new Date(Date.parse(now) + (clock ? 60_000 : 1300)).toISOString();
  return wait(async () => {
    try { return await send('results/schedule', board, { runId: run.runId, publishAt, reason, vacancies: 6 }, 202); }
    catch (error) { if (error.actual === 409) return null; throw error; }
  }, Boolean, 'schedule current snapshot');
}
async function publish(run, reason, inspect) {
  const release = await schedule(run, reason, true);
  assert(!(await get('results/me/history', ctx.people[0])).some(row => row.release.revision === release.revision));
  if (inspect) await inspect(release);
  await send('results/clock', board, { now: release.publishAt }, 200, 'PUT');
  const visible = await wait(() => get('results/me/history', ctx.people[0]),
    rows => rows.some(row => row.release.revision === release.revision), 'published revision');
  const current = visible.find(row => row.release.revision === release.revision);
  assert.equal(current.release.publishedAt, release.publishAt);
  ctx.revision = release.revision;
  ctx.publication = current;
  ctx.lastRun = run;
  await wait(() => get('notifications/departments', dept), rows => rows.some(row => row.revision === release.revision && row.status !== 'queued'), 'department delivery');
  return current;
}
function compose(...args) {
  const project = process.env.ASSESSMENT_PROJECT;
  assert(project?.startsWith('parikshahub-') && project !== 'parikshahub', 'Set ASSESSMENT_PROJECT for worker outage control');
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['compose','-p',project,'-f','docker-compose.yml','-f','docker-compose.assessment.yml',...args], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Docker exited with ' + code)));
  });
}

async function interruptedChunk(batch, offset, bytes) {
  await interruptChunk(base, scanner.token, batch, offset, bytes);
}
const scenarios = {
  async 1() {
    const candidate = await apply('timed-payment', ['None-A','None-B','None-C'], [], false);
    await fault('charge','commit-timeout');
    try {
      await send('application/payment', candidate, undefined, 503);
      const now = (await get('simulator/assessment')).now;
      const begin = await send('simulator/callback/' + id(candidate), finance, { status: 'success', dueAt: now });
      assert.equal(begin.status,'success');
      const dueAt = now + 3_600_000;
      await send('simulator/callback/' + id(candidate), finance, { status: 'success', dueAt },409);
      await send('simulator/clock/advance',board,{ advanceMs: 3_600_000 });
      const late = await send('simulator/callback/' + id(candidate), finance, { status:'success', dueAt });
      assert.equal(late.status,'success');
      const provider = (await get('simulator/operations/charges')).filter(row => row.id === 'exam:' + id(candidate));
      const callbacks = (await get('simulator/operations/callback-delivery')).filter(row => row.data.key === provider[0]?.id);
      assert.equal(provider.length,1); assert.equal(provider[0].version,1);
      assert.equal(callbacks.length,2); assert(callbacks.every(row => row.data.status === 'success'));
      const times = callbacks.map(row => row.data.now).sort((a,b) => a-b);
      assert(times[1] - times[0] >= 3_599_000);
      await Promise.all(Array.from({length: 8}, () => send('application/payment',candidate)));
      return { providerCharges: provider.length, successCallbacks: callbacks.length, virtualDelayMs: times[1] - times[0], concurrency: 8 };
    } finally { await fault('charge','success'); }
  },
  async 2() {
    await cohort();
    const first = await cards();
    const counts = first.reduce((groups, card) => ({ ...groups, [card.slotId]: (groups[card.slotId] ?? 0) + 1 }), {});
    assert(Object.values(counts).every(count => count === 4));
    assert.equal(new Set(first.map(card => card.candidateId)).size, 8);
    assert.equal((await get('allocation/cards/me',ctx.ineligible)).status,'waitlisted');
    assert.equal((await get('allocation/cards/me',ctx.capacityWait)).status,'waitlisted');
    const rerun = await allocate();
    assert.equal(rerun.allocated,0);
    assert.deepEqual(await cards(),first);
    return { counts, accommodationWaitlist:true, capacityWaitlist:true, sameCredentials:true };
  },
  async 4() {
    const roster = await cohort();
    const generationStarted = performance.now();
    const {batch} = await send('allocation/cards/batches',board,{ credentials: roster.map(row => row.credential), crashAfter: 4 },202);
    ctx.traceJobs.push({ kind:'card', id:batch });
    let recoveryObserved;
    const job = await wait(async () => {
      const current = await get('allocation/cards/batches/' + batch);
      if (current.crashedBy && recoveryObserved === undefined) recoveryObserved = performance.now();
      return current;
    }, job => job.status === 'complete', 'card restart');
    assert(job.crashedBy && job.worker !== job.crashedBy);
    assert.equal(job.cursor,8); assert.equal(new Set(job.written).size,8);
    const generationMs = Math.round(performance.now() - generationStarted);
    assert(recoveryObserved !== undefined, 'Persisted worker crash checkpoint was observed');
    const recoveryMs = Math.round(performance.now() - recoveryObserved);
    const downloadStarted = performance.now();
    for (const candidate of ctx.people) assert.equal(Buffer.from(await get('allocation/cards/me/pdf',candidate)).subarray(0,5).toString(),'%PDF-');
    return { batch, stoppedAt: job.crashAfter, killedWorker:job.crashedBy, restartedWorker:job.worker, downloaded:8, generationMs, recoveryMs, serialDownloadMs:Math.round(performance.now()-downloadStarted) };
  },
  async 7() {
    await cohort();
    for (const index of [0,1]) await attendance(index);
    const payload = Buffer.from(JSON.stringify([sheetInput(0),sheetInput(1)]));
    const digest = createHash('sha256').update(payload).digest('hex');
    const manifests = [];
    const checksBefore = await get('examination/audit');
    const batchIds = [];
    const split = Math.floor(payload.length/2);
    for (let copy=0; copy<3; copy++) {
      const batch = randomUUID();
      batchIds.push(batch);
      ctx.traceJobs.push({ kind:'scan', id:batch });
      const manifest = await send('examination/scans/batches/' + batch,scanner,{digest,length:payload.length},201);
      assert.equal(manifest.correlationId,traceId,'scan batch persists its originating trace');
      await send('examination/scans/batches/' + batch + '/chunk',scanner,{offset:0,bytes:payload.subarray(0,split).toString('base64')},200,'PUT');
      if (!copy) {
        await interruptedChunk(batch,split,payload.subarray(split));
        const progress = await send('examination/scans/batches/' + batch,scanner,{digest,length:payload.length},201);
        assert.equal(progress.offset,split);
        await send('examination/scans/batches/' + batch + '/complete',scanner,undefined,409);
      }
      await send('examination/scans/batches/' + batch + '/chunk',scanner,{offset:split,bytes:payload.subarray(split).toString('base64')},200,'PUT');
      const out = await send('examination/scans/batches/' + batch + '/complete',scanner);
      manifests.push(out.sheets);
      assert(out.sheets.every(sheet => sheet.state === 'accepted'));
    }
    assert.deepEqual(manifests[0],manifests[1]); assert.deepEqual(manifests[1],manifests[2]);
    manifests[0].forEach((sheet,index) => ctx.sheet.set(index,sheet));
    await writeFile(resolve(dir,'scanning-hub-fixture.json'),JSON.stringify({ correlationId:traceId,
      sheets:[sheetInput(0),sheetInput(1)], canonicalSheetIds:manifests[0].map(sheet => sheet.id) },null,2)+'\n');
    const eventList = await wait(() => get('examination/events'), value => value.entries.some(event =>
      event.type === 'SheetUploaded' && event.aggregateId === manifests[0][0].id && event.correlationId === traceId && event.consumedBy.includes('examination')),'sheet event consumer receipt');
    const sheetEvent = eventList.entries.find(event => event.type === 'SheetUploaded' && event.aggregateId === manifests[0][0].id && event.correlationId === traceId);
    assert(sheetEvent,'correlated SheetUploaded event exists in durable outbox');
    await writeFile(resolve(dir,'scanning-hub-fixture.json'),JSON.stringify({ correlationId:traceId,
      sheets:[sheetInput(0),sheetInput(1)], canonicalSheetIds:manifests[0].map(sheet => sheet.id), sheetEventId:sheetEvent.id },null,2)+'\n');
    const sheetCountBeforeReplay = (await get('examination/audit')).sheets;
    await send('examination/events/replay/' + sheetEvent.id,board,undefined,202);
    await wait(() => get('examination/events'), value => value.entries.some(event => event.id === sheetEvent.id && event.publishedAt && event.consumedBy.includes('examination')),'deduplicated event replay');
    assert.equal((await get('examination/audit')).sheets,sheetCountBeforeReplay,'duplicate event must not create another sheet');
    const seed = 20261220;
    let state = seed;
    const actions = [];
    for (let i = 0; i < 16; i++) {
      state = (Math.imul(state,1664525) + 1013904223) >>> 0;
      const batch = batchIds[(state >>> 16) % batchIds.length];
      const action = (state >>> 8) % 4;
      actions.push(action);
      if (action === 0) {
        const replay = await send('examination/scans/batches/' + batch + '/chunk',scanner,{offset:0,bytes:payload.subarray(0,split).toString('base64')},200,'PUT');
        assert.equal(replay.offset,payload.length);
      } else if (action === 1) {
        const manifest = await send('examination/scans/batches/' + batch,scanner,{digest,length:payload.length},201);
        assert.deepEqual(manifest,{offset:payload.length,complete:true,correlationId:traceId});
      } else if (action === 2) {
        const repeat = await send('examination/scans/batches/' + batch + '/complete',scanner);
        assert.deepEqual(repeat.sheets,manifests[0]);
      } else {
        const altered = Buffer.from(payload.subarray(0,split));
        altered[0] ^= 1;
        await send('examination/scans/batches/' + batch + '/chunk',scanner,{offset:0,bytes:altered.toString('base64')},409,'PUT');
      }
    }
    const checksAfter = await get('examination/audit');
    assert.equal(checksAfter.sheets,checksBefore.sheets + 2);
    return { interruptedAt:split,totalBytes:payload.length,sheetIds:manifests[0].map(row => row.id), repeatedBatches:2,
      duplicateEvent:sheetEvent.id, duplicateConsumer:'examination', correlationId:traceId, seed, actions };
  },
  async 10() {
    await ensureScans(); await key(false);
    const first = (await score()).run;
    await publish(first,'Final marks from original answer key');
    const oldSelection = ctx.publication.result.selection;
    await key(true);
    const second = (await score()).run;
    const revised = await publish(second,'Three corrected answers and one dropped question');
    assert.equal(first.marks.length,8); assert.equal(second.marks.length,8); assert.notEqual(first.runId,second.runId);
    assert.deepEqual(revised.result.explanation.questionChanges.map(row => row.question),[1,2,3]);
    assert(second.marks.some(mark => mark.normalCents !== first.marks.find(old => old.candidateId === mark.candidateId).normalCents));
    assert(second.marks.every(mark => mark.questionQuarters[3] === 4));
    ctx.walkthroughData = {
      email:ctx.people[0].email,candidateId:id(ctx.people[0]),sheetId:ctx.sheet.get(0).id,currentRevision:revised.release.revision,
      oldSelection,
    };
    return { initial:first.runId, rescored:second.runId, cohort:8, explanation:revised.result.explanation };
  },
  async 3() {
    await cohort();
    const first = await cards();
    ctx.oldCardForWalkthrough = first[0].credential;
    if (ctx.walkthroughData && process.env.WALKTHROUGH_FIXTURE) await writeFile(resolve(process.env.WALKTHROUGH_FIXTURE),JSON.stringify({
      ...ctx.walkthroughData,oldCard:ctx.oldCardForWalkthrough,
    },null,2)+'\n');
    if (ctx.walkthroughData && process.env.ASSESSMENT_WALKTHROUGH) await writeFile(resolve(process.env.ASSESSMENT_WALKTHROUGH),JSON.stringify({
      email:ctx.walkthroughData.email,candidateId:ctx.walkthroughData.candidateId,sheetId:ctx.walkthroughData.sheetId,
    },null,2)+'\n');
    const cancelled = await send('allocation/centres/cancel',board,{centre:ctx.centres.a});
    assert.equal(cancelled.revoked,4); assert.equal(cancelled.allocated,4);
    const second = await cards();
    assert.deepEqual(second.slice(4),first.slice(4));
    assert(second.slice(0,4).every((card,i) => card.credential !== first[i].credential && card.centre === ctx.centres.b));
    for (let i=0;i<4;i++) {
      await get('allocation/cards/verify/' + first[i].credential,null,404);
      await get('allocation/cards/verify/' + second[i].credential,null);
      const notices = await wait(() => get('notifications/me',ctx.people[i]), rows => rows.some(row => row.reason === 'Examination centre changed' && row.status === 'delivered'), 'relocation receipt');
      assert.equal(notices.filter(row => row.reason === 'Examination centre changed').length,1);
    }
    for (const person of ctx.people.slice(4)) assert(!(await get('notifications/me',person)).some(row => row.reason === 'Examination centre changed'));
    ctx.roster = second;
    return { affected:4, unaffected:4, revokedCredentials:4, logicalNotices:4 };
  },
  async 5() {
    const roster = await cohort();
    const {batch} = await send('allocation/cards/batches',board,{ credentials: roster.map(row => row.credential), paceMs:800 },202);
    ctx.traceJobs.push({ kind:'card', id:batch });
    await wait(() => get('allocation/cards/batches/' + batch), job => job.cursor > 0 && job.status === 'running', 'bulk active');
    const before = await get('allocation/cards/artifacts');
    const version = before.find(row => row.credential === roster[0].credential)?.photoVersion ?? 0;
    await send('application/photos',ctx.people[0],photo(23),201);
    const after = await wait(() => get('allocation/cards/artifacts'), rows => rows.some(row => row.credential === roster[0].credential && row.photoVersion > version), 'urgent photo');
    const progress = await get('allocation/cards/batches/' + batch);
    assert(progress.cursor < progress.total);
    const replacement = await get('allocation/cards/me',ctx.people[0]);
    assert.notEqual(replacement.verificationCredential,roster[0].verificationCredential);
    await get('allocation/cards/verify/' + roster[0].verificationCredential,null,404);
    await get('allocation/cards/verify/' + replacement.verificationCredential,null);
    assert(before.filter(row => row.credential !== roster[0].credential).every(row => after.some(current => JSON.stringify(current) === JSON.stringify(row))));
    await wait(() => get('allocation/cards/batches/' + batch), job => job.status === 'complete', 'bulk complete');
    return { changedCredential:roster[0].credential, bulkCursorAtRegeneration:progress.cursor, bulkTotal:progress.total };
  },
  async 9() {
    await cohort(); await key(false,false);
    const {id: oid} = await send('examination/objections',ctx.people[0],{ question:2, reason:'Synthetic alternate answer challenge' },201);
    await send('examination/objections/' + oid + '/pay',ctx.people[0]);
    const action = 'examination/objections/' + oid + '/resolve';
    const decision = { upheld:true, reason:'Expert reviewed the alternate answer' };
    await fault('refund','commit-timeout');
    try {
      await send(action,expert,decision,503);
      const results = await Promise.all(Array.from({length:8}, () => send(action,expert,decision)));
      assert(results.every(row => row.status === 'upheld'));
      const effects = (await get('simulator/operations/refunds')).filter(row => row.id === 'refund:' + oid);
      assert.equal(effects.length,1); assert.equal(effects[0].version,1);
      return { objection:oid, providerRefunds:1, retries:8 };
    } finally { await fault('refund','success'); }
  },
  async 11() {
    await ensureScans(); await key(true);
    const {id: jobId} = await send('examination/scoring-jobs',board,{ crashAfter:4 },202);
    let recoveryObserved;
    const job = await wait(async () => {
      const current = await get('examination/scoring-jobs/' + jobId);
      if (current.crashedBy && recoveryObserved === undefined) recoveryObserved = performance.now();
      return current;
    }, current => ['complete','stale'].includes(current.status), 'scoring worker restart');
    assert(job.crashedBy && job.worker !== job.crashedBy);
    assert.equal(job.cursor,8); assert.equal(job.run.marks.length,8);
    assert.equal(new Set(job.run.marks.map(mark => mark.sheetId)).size,8);
    assert(recoveryObserved !== undefined, 'Persisted worker crash checkpoint was observed');
    const recoveryMs = Math.round(performance.now() - recoveryObserved);
    const repeat = await score();
    assert.equal(repeat.runId,job.runId);
    return { killedWorker:job.crashedBy, restartedWorker:job.worker, checkpoint:4, runId:job.runId, marks:8, recoveryMs };
  },
  async 12() {
    await ensureScans(); await key(false);
    const {run} = await score();
    const published = await publish(run,'Scheduled publication using the injected clock', async release => {
      await send('results/clock',board,{now:new Date(Date.parse(release.publishAt)-1).toISOString()},200,'PUT');
      assert(!(await get('results/me/history',ctx.people[0])).some(row => row.release.revision === release.revision));
    });
    let outage = false;
    if (process.env.ASSESSMENT_PROJECT) {
      await compose('stop','scoring-worker','examination');
      try {
        await get('examination/healthz',board,503);
        const reads = await Promise.all(Array.from({length:12},(_,i) => get('results/me',ctx.people[i%8])));
        assert(reads.every(row => row.release.revision === published.release.revision && row.result));
        outage = true;
      } finally { await compose('start','examination','scoring-worker'); }
    } else if (process.env.ASSESSMENT_DOCKER_HANDSHAKE) {
      const prefix = process.env.ASSESSMENT_DOCKER_HANDSHAKE;
      await writeFile(prefix + '.requested', 'Stop examination and scoring-worker');
      await wait(async () => {
        try { return Boolean(await stat(prefix + '.stopped')); } catch { return false; }
      }, Boolean, 'Docker services stopped');
      await get('examination/healthz',board,503);
      const reads = await Promise.all(Array.from({length:12},(_,i) => get('results/me',ctx.people[i%8])));
      assert(reads.every(row => row.release.revision === published.release.revision && row.result));
      await writeFile(prefix + '.verified', '12 candidate result lookups succeeded');
      await wait(async () => {
        try { return Boolean(await stat(prefix + '.restarted')); } catch { return false; }
      }, Boolean, 'Docker services restarted');
      outage = true;
    } else {
      assert.equal(await get('results/me',ctx.people[0]).then(row => row.release.revision),published.release.revision);
    }
    return { publication:published.release.publishAt, scoringOutageActuallyVerified:outage };
  },
  async 13() {
    await ensureScans();
    const profile = async () => (await get('simulator/operations/sms-profile'))[0]?.data;
    const prior = await profile();
    await send('simulator/clock/advance',board,{advanceMs:1000});
    await fault('sms','sms-profile');
    try {
      const prefix = 'sms:assessment:' + randomUUID();
      const replies = [];
      for (let i=0;i<105;i++) replies.push(await send('simulator/sms/assessment-attempt',board,{ key: prefix + ':' + i }));
      assert.equal(replies.filter(row => row.status === 'success').length,98);
      const counts = await profile();
      assert.equal(counts.total - (prior?.total ?? 0),100);
      assert.equal(counts.dropped - (prior?.dropped ?? 0),2);
      assert.equal(counts.limited - (prior?.limited ?? 0),5);
      await send('simulator/clock/advance',board,{advanceMs:1000});
      for (let i=0;i<49;i++) await send('simulator/sms/assessment-attempt',board,{key:prefix + ':prep-' + i});
      await key(true);
      const {run} = await score();
      const published = await publish(run,'Receipt reconciliation for simulated SMS quota');
      const delivered = await Promise.all(ctx.people.map(person => wait(() => get('notifications/me',person),
        rows => rows.some(row => row.revision === published.release.revision && row.reason === published.release.reason && row.status === 'delivered'), 'notification receipt')));
      const matches = delivered.map(rows => rows.filter(row => row.revision === published.release.revision && row.reason === published.release.reason));
      assert(matches.every(list => list.length === 1));
      assert(matches.some(list => list[0].channel === 'whatsapp'));
      return { limitPerSecond:100, accepted:100, silentDrops:2, quotaDeferrals:5, successfulCandidates:8 };
    } finally { await fault('sms','success'); }
  },
  async 14() {
    await ensureScans(); await key(true);
    const raw = (await score({normalisation:'raw'})).run;
    const original = await publish(raw,'Imported legacy normalisation');
    const corrected = (await score()).run;
    const at = await schedule(corrected,'Corrected normalisation and merit ranks',true);
    await fault('department','unavailable');
    try {
      await send('results/clock',board,{now:at.publishAt},200,'PUT');
      const history = await wait(() => get('results/me/history',ctx.people[0]), rows => rows.some(row => row.release.revision === at.revision),'correction');
      assert.deepEqual(history.find(row => row.release.revision===original.release.revision),original);
      assert.equal(at.revision, original.release.revision + 1);
      const beforeMerit = await get('results/merit/' + original.release.revision);
      const afterMerit = await get('results/merit/' + at.revision);
      assert(afterMerit.some(row => beforeMerit.find(old => old.candidateId === row.candidateId)?.rank !== row.rank));
      await wait(() => get('notifications/departments',dept), rows => rows.some(row => row.revision === at.revision && row.attempts > 0 && row.status === 'queued'),'failed department attempt');
      await fault('department','success');
      const receipts = await wait(() => get('notifications/departments',dept), rows => rows.some(row => row.revision === at.revision && row.status === 'delivered'),'department recovery');
      assert.equal(receipts.filter(row => row.revision === at.revision).length,1);
      ctx.revision = at.revision;
      return { previousRevision:original.release.revision, correctedRevision:at.revision, rankChanges:afterMerit.filter(row => beforeMerit.find(old => old.candidateId === row.candidateId)?.rank !== row.rank).length };
    } finally { await fault('department','success'); }
  },
  async 15() {
    await ensureScans();
    const accepted = ctx.sheet.get(0);
    assert.equal((await attendance(0,false,4)).present,false);
    assert.equal((await attendance(0,true,3)).present,false);
    const review = await get('examination/review',reviewer);
    assert(review.some(row => row.id === accepted.id && /absent/.test(row.reason)));
    await key(false);
    const preview = await score({preview:true});
    assert.equal(preview.sheetCount,7);
    await send('examination/scoring-jobs',board,{},409);
    await attendance(0,true,5);
    await send('examination/sheets/' + accepted.id + '/review',reviewer,{decision:'accepted',reason:'Reconciled attendance and confirmed original sheet'},200,'PUT');
    assert.equal((await score()).run.marks.length,8);
    return { ignoredRevision:3, acceptedAbsence:4, excludedFromPreview:1, recoveredRevision:5 };
  },
  async 16() {
    await cohort(); await attendance(0);
    const image = generatedImage(16,true);
    const quarantined = await send('examination/sheets',scanner,{...sheetInput(0),image},201);
    assert.equal(quarantined.state,'quarantine');
    const alerts = await wait(() => get('notifications/review-alerts',reviewer), rows => rows.some(row => row.sheetId === quarantined.id),'review alert');
    assert.equal(alerts.filter(row => row.sheetId === quarantined.id).length,1);
    const valid = await scan(1,true,177);
    assert.notEqual(valid.id,ctx.sheet.get(1)?.id);
    if (valid.state === 'review') {
      assert(ctx.sheet.has(1));
      await send('examination/sheets/' + valid.id + '/review',reviewer,{decision:'rejected',reason:'Readable alternate scan duplicates the accepted original'},200,'PUT');
    } else {
      assert.equal(valid.state,'accepted');
      ctx.sheet.set(1,valid);
    }
    await send('examination/sheets/' + quarantined.id + '/review',reviewer,{decision:'rejected',reason:'Replaced corrupted upload'},200,'PUT');
    return { quarantined:quarantined.id, subsequentValid:valid.id, alerts:1 };
  },
  async 17() {
    const [legacy,current] = await Promise.all([register('schema-v1-' + suffix + '@demo.pariksha.test'),
      register('schema-v2-' + suffix + '@demo.pariksha.test')]);
    await Promise.all([
      send('application/photos',legacy,photo(42),201,'POST',{'x-event-version':'1'}),
      send('application/photos',current,photo(43),201,'POST',{'x-event-version':'2'}),
    ]);
    const both = await wait(() => get('allocation/cards/compatibility'), data => data.legacy.some(row => row.data.candidateId === id(legacy)) &&
      [legacy,current].every(person => data.current.some(row => row.id === id(person))),'concurrent consumer rollout');
    assert(!both.legacy.some(row => row.data.candidateId === id(current)));
    const events = await get('application/events');
    const receipt = both.legacy.find(row => row.data.candidateId === id(legacy));
    assert.equal(receipt.data.schemaVersion,1);
    assert(events.entries.some(row => row.id === receipt.id && row.type === 'CandidatePhotoUpdated'));
    const newEvent = events.entries.find(row => row.aggregateId === id(current) && row.type === 'CandidatePhotoUpdated');
    if (newEvent) assert.equal(newEvent.schemaVersion,2);
    return { legacySchema:1,newSchema:2,legacyCandidate:id(legacy),newCandidate:id(current),legacyEvent:receipt.id, newEvent:newEvent?.id };
  },
  async 18() {
    if (!ctx.revision) {
      await ensureScans(); await key(false); await publish((await score()).run,'Rebuild fixture results');
    }
    const route = 'results/merit/' + ctx.revision;
    const original = await get(route);
    assert(original.length > 0);
    const deleted = await send(route,board,undefined,200,'DELETE');
    assert.equal(deleted.removed,original.length);
    assert.deepEqual(await get(route),[]);
    const result = await send(route + '/rebuild',board);
    assert.equal(result.count,original.length);
    assert.deepEqual(await get(route),original);
    return { revision:ctx.revision,deleted:deleted.removed,rebuilt:result.count,sha256:createHash('sha256').update(JSON.stringify(original)).digest('hex') };
  },
  async 6() {
    const roster = await cohort();
    const {batch} = await send('allocation/cards/batches',board,{credentials:roster.map(row => row.credential), paceMs:600},202);
    ctx.traceJobs.push({ kind:'card', id:batch });
    const before = await get('allocation/cards/batches/' + batch);
    assert(before.cursor < before.total);
    const started = performance.now();
    const downloads = await Promise.all(Array.from({length:24},(_,i) => get('allocation/cards/me/pdf',ctx.people[i%8])));
    const downloadMs = Math.round(performance.now() - started);
    const after = await wait(() => get('allocation/cards/batches/' + batch), job => job.status === 'complete','card availability');
    assert(downloads.every(pdf => Buffer.from(pdf).subarray(0,5).toString() === '%PDF-'));
    assert.equal(after.written.length,8);
    return { concurrentDownloads:24, downloadMs, totalMs:Math.round(performance.now()-started),initialCursor:before.cursor,completed:8 };
  },
  async 8() {
    await ensureScans(); await key(false);
    const validRun = (await score()).run;
    const unreadable = await scan(0,false,27);
    assert.equal(unreadable.state,'review');
    const partial = await score({preview:true});
    assert.equal(partial.sheetCount,7);
    assert(partial.blockers.length > 0);
    await send('examination/scoring-jobs',board,{},409);
    const { now } = await get('results/clock');
    await send('results/schedule',board,{ runId:validRun.runId, publishAt:new Date(Date.parse(now)+60000).toISOString(),
      reason:'This stale run must not publish', vacancies:6 },409);
    await send('examination/sheets/' + unreadable.id + '/review',reviewer,{decision:'rejected',reason:'Verified readable original already accepted'},200,'PUT');
    const completed = await score();
    assert.equal(completed.run.marks.length,8);
    const correlated = await wait(() => get('examination/events'), value => value.entries.some(event =>
      event.type === 'SheetUploaded' && event.aggregateId === ctx.sheet.get(1).id && event.correlationId === traceId && event.consumedBy.includes('examination')),'walkthrough sheet event');
    const sheetEvent = correlated.entries.find(event => event.type === 'SheetUploaded' && event.aggregateId === ctx.sheet.get(1).id && event.correlationId === traceId);
    await writeFile(resolve(dir,'scanning-hub-fixture.json'),JSON.stringify({ correlationId:traceId,
      sheets:[sheetInput(1)], canonicalSheetIds:[ctx.sheet.get(1).id], sheetEventId:sheetEvent.id },null,2)+'\n');
    return { previewScores:7,blockedWhileUnreadable:true,finalScores:8 };
  },
};

async function audit() {
  const results = await Promise.all(['application','allocation','examination','results','notifications'].map(async name => {
    const data = await wait(() => get(name + '/audit'), values => Object.values(values.checks).every(Boolean), name + ' global invariants');
    return [name, data];
  }));
  if (ctx.people[0]) {
    const owner = ctx.people[0], stranger = ctx.people[1];
    await get('application/applications/' + id(owner),owner);
    await get('application/applications/' + id(owner),stranger,404);
    if (!ctx.privacy) ctx.privacy = await register('private-photo-' + suffix + '@demo.pariksha.test');
    await send('application/photos',ctx.privacy,photo(90),201);
    await get('application/photos/' + id(ctx.privacy),ctx.privacy);
    await get('application/photos/' + id(ctx.privacy),stranger,404);
    const sheet = ctx.sheet.get(0);
    if (sheet) {
      await get('examination/sheets/' + sheet.id + '/image',owner);
      await get('examination/sheets/' + sheet.id + '/image',stranger,404);
    }
    results.push(['privacy',{ checks:{ I10:true }, resources:sheet?3:2 }]);
  }
  return Object.fromEntries(results);
}
for (const number of numbers) {
  const started = performance.now();
  let record;
  try {
    const outcome = await scenarios[number]();
    const invariants = await audit();
    const passed = number !== 12 || outcome.scoringOutageActuallyVerified;
    record = { number, status:passed ? 'PASS' : 'PARTIAL', outcome, invariants };
    if (!passed) process.exitCode=1;
  } catch (error) {
    record = { number, status:'FAIL', error:error.stack ?? String(error) };
    process.exitCode=1;
  }
  record.durationMs = Math.round(performance.now()-started);
  record.fixture = suffix;
  record.verifiedAt = new Date().toISOString();
  await writeFile(resolve(dir, 'scenario-' + String(number).padStart(2,'0') + '.json'), JSON.stringify(record,null,2)+'\n');
  observed.push({number,status:record.status});
  if (ctx.publication && ctx.people[0]?.email && ctx.sheet.has(0)) {
    await writeFile(resolve(dir,'load-fixture.json'), JSON.stringify({ email:ctx.people[0].email, candidateId:id(ctx.people[0]),
      sheetId:ctx.sheet.get(0).id, resultRevision:ctx.publication.release.revision },null,2)+'\n');
  }
  console.log(record.status + ' scenario ' + number, record.error ?? record.outcome);
}
if (requested === 'all' && process.exitCode !== 1) {
  try {
    const serviceEvents = {};
    for (const service of ['application','allocation','examination','results','notifications']) {
      const result = await get(service + '/events');
      serviceEvents[service] = result.entries.filter(event => event.correlationId === traceId);
      assert(serviceEvents[service].length > 0, 'No correlated events from ' + service);
    }
    const requireEvent = (service, type) => {
      const event = serviceEvents[service].find(row => row.type === type);
      assert(event, 'Missing correlated ' + type + ' event from ' + service);
      return event;
    };
    const sourceEvents = [
      requireEvent('application','ApplicationSubmitted'),
      requireEvent('application','PaymentConfirmed'),
      requireEvent('allocation','SeatAllocated'),
      requireEvent('examination','SheetUploaded'),
      requireEvent('examination','ResultSnapshotPrepared'),
      requireEvent('results','ResultRevisionPublished'),
      requireEvent('notifications','NotificationDelivered'),
    ];
    const inboxes = {};
    for (const service of ['allocation','examination','results','notifications']) {
      const result = await get(service + '/events/inbox?correlationId=' + encodeURIComponent(traceId));
      inboxes[service] = result.entries;
    }
    const receipt = (service, event) => {
      const row = inboxes[service].find(item => item.eventId === event.id && item.correlationId === traceId && item.eventType === event.type);
      assert(row,'Missing correlated ' + event.type + ' inbox receipt in ' + service);
      return { consumer:row.consumer,eventId:row.eventId,correlationId:row.correlationId,processedAt:row.processedAt };
    };
    const eventProof = sourceEvents.map(event => ({ ...event,
      receipt: event.type === 'PaymentConfirmed' ? receipt('allocation',event)
        : event.type === 'SeatAllocated' || event.type === 'ResultSnapshotPrepared' || event.type === 'SheetUploaded'
        ? receipt(event.type === 'SeatAllocated' || event.type === 'SheetUploaded' ? 'examination' : 'results',event)
        : event.type === 'ResultRevisionPublished' ? receipt('notifications',event) : undefined,
    }));
    const jobs = [];
    for (const item of ctx.traceJobs) {
      const path = item.kind === 'allocation' ? 'allocation/jobs/' + item.id
        : item.kind === 'card' ? 'allocation/cards/batches/' + item.id
        : item.kind === 'scan' ? 'examination/scans/batches/' + item.id
        : 'examination/scoring-jobs/' + item.id;
      const job = await get(path,item.kind === 'scan' ? scanner : board);
      assert.equal(job.correlationId,traceId,item.kind + ' job lost the originating correlation ID');
      jobs.push({ kind:item.kind,id:item.id,correlationId:job.correlationId,status:job.status ?? (job.complete ? 'complete' : 'in-progress') });
    }
    const trace = { status:'PASS', correlationId:traceId, services:Object.fromEntries(Object.entries(serviceEvents).map(([service,entries])=>[service,entries.length])),
      events:eventProof.map(({id,type,producer,correlationId,causationId,consumedBy})=>({id,type,producer,correlationId,causationId,consumedBy})), jobs, verifiedAt:new Date().toISOString() };
    await writeFile(resolve(dir,'correlation-trace.json'),JSON.stringify(trace,null,2)+'\n');
    console.log('PASS end-to-end correlation trace',trace);
  } catch (error) {
    process.exitCode=1;
    await writeFile(resolve(dir,'correlation-trace.json'),JSON.stringify({status:'FAIL',correlationId:traceId,error:String(error),verifiedAt:new Date().toISOString()},null,2)+'\n');
    console.error('FAIL end-to-end correlation trace',error);
  }
}
console.log(observed);
