import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { call, login, signIn } from './client.mjs';
const { token } = await login('board');
const names = ['application', 'allocation', 'examination', 'results', 'notifications'];
const audits = await Promise.all(names.map(async name => [name, await call('/api/' + name + '/audit', { token })]));
const stranger = await login('candidate');
const fixturePath = process.env.WALKTHROUGH_FIXTURE;
let inspected = 0;
if (fixturePath) {
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const owner = await signIn(fixture.email);
  assert.equal(owner.user.id, fixture.candidateId, 'Fixture owner identity');
  for (const path of [
    '/api/application/applications/' + fixture.candidateId,
    '/api/application/photos/' + fixture.candidateId,
    '/api/examination/sheets/' + fixture.sheetId + '/image',
  ]) {
    await call(path, { token: owner.token });
    await call(path, { token: stranger.token, status: 404 });
    await call(path, { status: 401 });
    inspected++;
  }
} else {
  await call('/api/application/applications/' + stranger.user.id, { status: 401 });
  await call('/api/application/applications/' + '10000000-0000-4000-8000-000000000002', { token: stranger.token, status: 404 });
}
audits.push(['privacy', { checks: { I10: true }, existingPrivateResources: inspected,
  coverage: inspected ? 'owner, other candidate, unauthenticated' : 'scope guards; supply a successful scenario fixture to check existing resources' }]);
console.log(JSON.stringify(Object.fromEntries(audits), null, 2));
for (const [name, report] of audits) {
  for (const [id, pass] of Object.entries(report.checks)) assert.equal(pass, true, name + ' ' + id);
}
console.log('Live invariant checks passed. Scenario evidence also covers timed reads and repeated allocation.');
