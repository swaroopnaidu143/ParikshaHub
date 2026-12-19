import { readFile, writeFile } from 'node:fs/promises';
const rows = [
  [1,'Minimum','Committed charge, timeout and delayed success callback','services/simulator/routes.ts · services/application/routes.ts'],
  [2,'Minimum','Deterministic allocation with capacity and accommodations','services/allocation/algorithm.ts · services/allocation/routes.ts'],
  [3,'Strong','Centre cancellation, targeted reassignment and delivery','services/allocation/routes.ts · services/notifications/routes.ts'],
  [4,'Minimum','Bulk cards survive worker termination and restart','services/allocation/card-jobs.ts'],
  [5,'Strong','Urgent photograph-driven card replacement','services/allocation/card-jobs.ts · services/application/routes.ts'],
  [6,'Remaining','Concurrent downloads and generation progress','services/allocation/card-jobs.ts · services/allocation/routes.ts'],
  [7,'Minimum','Interrupted batch, resumed upload and duplicate batches','services/examination/batches.ts · services/examination/routes.ts'],
  [8,'Remaining','Manual review, independent scoring and publication barrier','services/examination/scoring-jobs.ts · services/examination/routes.ts'],
  [9,'Strong','Paid objections and one upheld refund under retries','services/examination/routes.ts'],
  [10,'Minimum','Three changed answers, a dropped question and explanations','services/examination/scoring-jobs.ts · services/results/routes.ts'],
  [11,'Strong','Scoring worker termination, restart and complete rescoring','services/examination/scoring-jobs.ts'],
  [12,'Strong','Injected publication time and outage-tolerant result reads','services/results/routes.ts · scripts/assessment-docker.ps1'],
  [13,'Strong','100 SMS/s, 2% silent drops and alternate delivery','services/simulator/routes.ts · services/notifications/routes.ts'],
  [14,'Outstanding','Corrected normalisation, reordered ranks and department recovery','services/examination/scoring-jobs.ts · services/results/routes.ts'],
  [15,'Outstanding','Out-of-order attendance and exclusion until resolution','services/examination/routes.ts · services/examination/scoring-jobs.ts'],
  [16,'Strong','Corrupt image quarantine, reviewer alert and ingest continuation','services/examination/scan-image.ts · services/notifications/routes.ts'],
  [17,'Outstanding','Concurrent V1 and V2 producers and consumers','packages/contracts/events.ts · packages/event-bus/broker.ts'],
  [18,'Outstanding','Isolated merit projection deletion and exact rebuild','services/results/routes.ts'],
];
const invariants = [
  ['I1','One charge and one upheld refund','services/application/routes.ts · services/examination/routes.ts',[1,9]],
  ['I2','Centre and shift capacity','prisma/migrations/202612190001_initial/migration.sql',[2,3]],
  ['I3','One active seat and repeatability','services/allocation/algorithm.ts · services/allocation/routes.ts',[2,3]],
  ['I4','No lost or duplicate accepted sheets or marks','services/examination/batches.ts · services/examination/scoring-jobs.ts',[7,11,15]],
  ['I5','Image, key and normalisation lineage','services/examination/scoring-jobs.ts',[10,11]],
  ['I6','No early or incomplete publication','services/examination/scoring-jobs.ts · services/results/routes.ts',[8,10,12]],
  ['I7','Immutable revisions and reasons','services/results/routes.ts',[10,14,18]],
  ['I8','Authoritative credential revocation','services/allocation/routes.ts · services/results/routes.ts',[3,5,14]],
  ['I9','Logical notification delivery with provider idempotency','services/notifications/routes.ts · services/simulator/routes.ts',[3,13,14]],
  ['I10','Isolation of details, photo and sheet image','apps/api-gateway/gateway.ts · services/application/routes.ts · services/examination/routes.ts',[7,10]],
];
const reports = new Map();
const names = new Map();
for (const [n] of rows) {
  const name = 'scenario-' + String(n).padStart(2,'0') + '.json';
  names.set(n,name);
  try { reports.set(n, JSON.parse(await readFile('reports/assessment/' + name,'utf8'))); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const proof = n => reports.has(n) ? '[Run](../reports/assessment/' + names.get(n) + ')' : 'Pending live evidence';
const state = n => reports.get(n)?.status ?? 'PARTIAL';
const links = s => s.split(' · ').map(path => '[' + path.split('/').at(-1) + '](../' + path + ')').join(' · ');
const lines = rows.map(([n,level,title,path]) => '| ' + [n,level,title,links(path),'[Live test](../scenarios/assessment.mjs)', '`npm run scenario -- ' + n + '`',proof(n),state(n)].join(' | ') + ' |');
const invRows = invariants.map(([id,title,path,refs]) => {
  const yes = refs.every(n => state(n) === 'PASS');
  const evidence = refs.map(n => reports.has(n) ? '[S' + n + '](../reports/assessment/' + names.get(n) + ')' : 'S' + n + ' pending').join(' · ');
  const status = yes ? 'PASS' : refs.some(n => state(n) === 'FAIL') ? 'FAIL' : 'PARTIAL';
  return '| ' + [id,title,links(path),'[Live tests](../scenarios/assessment.mjs) · [Checker](../scripts/audit.mjs)','`npm run invariants:check`',evidence,status].join(' | ') + ' |';
});
const matrix = [
  '# Official assessment traceability','',
  'The 18 scenarios and ten invariants from the final verification prompt are the authoritative criteria. Status follows executable evidence against the isolated local environment.',
  '', '## Scenarios','',
  '| Scenario | Level | Description | Implementation | Automated test | Runner | Evidence | Status |',
  '| ---: | --- | --- | --- | --- | --- | --- | --- |',
  ...lines,'','## Invariants','',
  '| Invariant | Requirement | Implementation | Automated test | Checker | Evidence | Status |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...invRows,'',
].join('\n');
await writeFile('docs/TRACEABILITY.md',matrix);
const count = Object.fromEntries(['PASS','PARTIAL','FAIL','NOT IMPLEMENTED'].map(status => [status,rows.filter(([n]) => state(n) === status).length]));
let updated;
try { updated = JSON.parse(await readFile('reports/load-tests/assessment-result-lookup.json','utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
let down;
try { down = JSON.parse(await readFile('reports/load-tests/assessment-scoring-outage.json','utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const performance = updated
  ? '| Isolated assessment | ' + updated.requests + ' | ' + updated.statuses['200'] + ' | ' + updated.requestsPerSecond + ' | ' + updated.latencyMs.p95 + ' ms |'
  : '| Isolated assessment | Pending repeat measurement | | | |';
await writeFile('docs/FINAL_REPORT.md',[
  '# Final assessment report','',
  Object.entries(count).map(([status,n]) => '**' + status + '** ' + n).join(' · '),'',
  '[Official scenario and invariant matrix](TRACEABILITY.md) · [Operations](operations.md) · [Solution](solution.md)','',
  '## Measured result lookups','',
  '| Run | Requests | HTTP 200 | Requests/s | p95 |','| --- | ---: | ---: | ---: | ---: |',
  '| Original local baseline | 2,000 | 2,000 | 47.64 | 1,437.51 ms |',performance,
  ...(down ? ['| Examination and Scoring stopped | '+down.requests+' | '+down.statuses['200']+' | '+down.requestsPerSecond+' | '+down.latencyMs.p95+' ms |'] : []),'',
  'Both primary measurements used 40 concurrent requests. The outage sample used 20. The result records and competing host workloads can differ between runs. [Baseline JSON](../reports/load-tests/result-lookup.json) · [Repeat JSON](../reports/load-tests/assessment-result-lookup.json) · [Outage JSON](../reports/load-tests/assessment-scoring-outage.json)','',
  'The new result read path joins the committed publication pointer, release and candidate entry in one indexed PostgreSQL statement. The gateway still checks current sessions through the Application service. The scale plan targets roughly 556 average lookups per second. Notification throughput of 500 successful deliveries per second requires additional channel capacity because the SMS contract allows 100 attempts per second. The local test does not establish either production capacity target.','',
  '## Evidence scope','',
  'The assessment uses synthetic data, a single host, PostgreSQL namespaces, bounded uploads and local provider simulations. A delayed callback uses a one-hour virtual advance. Worker crash tests use SIGKILL after persisted checkpoints, with the Compose restart policy providing the replacement process. A provider receipt and stable operation key bound the logical delivery claim. A successful help-desk or handset receipt is outside the simulated contract.','',
  'JPEG inspection checks framing and PNG inspection decodes and validates the image data. The corrupt-image scenario exercises PNG. Production high-volume scanning would benefit from a sandboxed decoder for all supported formats. The merit drill deletes only the derived projection. Authoritative release rows and source history stay immutable.','',
  'Use the matrix for any failed or partially exercised criteria. Production workloads require sharded cohorts, object-store lifecycle controls, authenticated replica reads with a consistent publication pointer, quota coordination and an external provider capacity test.',''
].join('\n'));
console.log(count);
