import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { call, eventually, login } from '../scripts/client.mjs';

const { token } = await login('board');
const path = '/api/allocation/';
function compose(...args) {
  return new Promise((resolve, reject) => {
    const process = spawn('docker', ['compose', '--progress', 'quiet', ...args], { stdio: 'inherit' });
    process.once('error', reject);
    process.once('close', code => code === 0 ? resolve() : reject(new Error('Docker Compose exited with code ' + code)));
  });
}
const before = await call(path + 'audit', { token });
const beforeInbox = (await call(path + 'events', { token })).inbox;
await compose('stop', 'allocation-worker');
let job;
try {
  ({ job } = await call(path + 'allocate', { token, method: 'POST', status: 202 }));
  const queued = await call(path + 'jobs/' + job, { token });
  assert.equal(queued.status, 'queued');
  const evidence = await eventually(() => call(path + 'events', { token }),
    value => value.entries.find(row => row.type === 'AllocationRequested')?.publishedAt, 'confirmed publish while worker stopped');
  console.log('PASS broker confirmed the persisted allocation request while its worker was stopped');
  const event = evidence.entries.find(row => row.type === 'AllocationRequested');
  await call(path + 'events/replay/' + event.id, { token, method: 'POST', status: 202 });
} finally {
  await compose('start', 'allocation-worker');
}
const result = await eventually(() => call(path + 'jobs/' + job, { token }),
  value => value.status === 'complete', 'restarted allocation worker');
const after = await call(path + 'audit', { token });
const afterInbox = (await call(path + 'events', { token })).inbox;
assert.equal(afterInbox, beforeInbox + 1);
assert.equal(after.active, before.active + result.allocated);
assert.equal(after.checks.I2, true);
assert.equal(after.checks.I3, true);
console.log('PASS restored worker processed a replayed event without duplicate active allocation');
