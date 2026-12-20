import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('records the candidate, live card-worker recovery and invariant evidence', async ({ page, request }) => {
  const fixturePath = process.env.ASSESSMENT_WALKTHROUGH;
  test.skip(!fixturePath, 'Supply the fixture produced by the isolated official scenario runner');
  if (!fixturePath) return;
  test.setTimeout(150_000);
  const fixture = JSON.parse(readFileSync(fixturePath,'utf8')) as { email:string; candidateId:string; sheetId:string };
  const password = 'ParikshaDemo2026!';
  const credentials = await request.post('/api/application/login',{data:{email:'board@demo.pariksha.test',password}});
  expect(credentials.ok()).toBe(true);
  const headers = { authorization:'Bearer ' + (await credentials.json()).token };
  const get = async (path:string) => {
    const result = await request.get('/api/' + path,{headers});
    expect(result.ok(), path + ' returned HTTP ' + result.status()).toBe(true);
    return result.json();
  };
  const slide = async (title:string, detail:string) => {
    await page.setContent('<meta charset="utf-8"><style>body{margin:0;padding:9vh 9vw;background:#10233c;color:#ecf3fc;font:24px system-ui}h1{font-size:48px}pre{background:#192e47;padding:24px;line-height:1.6;white-space:pre-wrap}</style><h1></h1><pre></pre>');
    await page.locator('h1').evaluate((el,value) => { el.textContent=value; },title);
    await page.locator('pre').evaluate((el,value) => { el.textContent=value; },detail);
  };
  await slide('ParikshaHub architecture','React → Express gateway → service-owned PostgreSQL\nRabbitMQ events connect Application, Allocation, Examination and Results.\nDurable card and scoring workers resume SQL checkpoints.\nPrivate object storage retains source scans and generated cards.');
  await page.waitForTimeout(5000);
  await page.goto('/');
  await page.getByLabel('Email address').fill(fixture.email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button',{name:'Sign in'}).click();
  await expect(page.getByRole('heading',{name:'Candidate portal'})).toBeVisible({timeout:20000});
  await expect(page.getByText('Normalised marks',{exact:true})).toBeVisible({timeout:20000});
  const pdf = page.waitForEvent('download');
  await page.getByRole('button',{name:'Download PDF'}).click();
  expect((await pdf).suggestedFilename()).toMatch(/admit-card/);
  await page.waitForTimeout(7000);

  const artifacts = await get('allocation/cards/artifacts') as {credential:string; verificationCredential?:string}[];
  const active = [];
  for (const card of artifacts) {
    const status = await request.get('/api/allocation/cards/verify/' + (card.verificationCredential ?? card.credential));
    if (status.ok()) active.push(card.credential);
  }
  expect(active.length).toBeGreaterThanOrEqual(4);
  const response = await request.post('/api/allocation/cards/batches',{headers,data:{ credentials:active, crashAfter:2 }});
  expect(response.status()).toBe(202);
  const { batch } = await response.json();
  await slide('Scenario 4 · persisted card batch','Batch '+batch+'\nThe card worker will receive SIGKILL after its second committed checkpoint.');
  let recovered: { worker:string; crashedBy:string; cursor:number; total:number; written:string[]; status:string };
  await expect.poll(async () => {
    recovered = await get('allocation/cards/batches/' + batch);
    await slide('Scenario 4 · live worker status','Cards processed: ' + recovered.cursor + ' / ' + recovered.total +
      '\nKilled instance: ' + (recovered.crashedBy ?? 'waiting for checkpoint') +
      '\nCurrent instance: ' + (recovered.worker ?? 'queued'));
    return recovered.status;
  },{ timeout:75_000, intervals:[400,800,1200] }).toBe('complete');
  expect(recovered!.crashedBy).toMatch(/^[0-9a-f-]{36}$/i);
  expect(recovered!.worker).not.toEqual(recovered!.crashedBy);
  expect(new Set(recovered!.written).size).toBe(active.length);
  await page.waitForTimeout(4500);

  const checks = [];
  for (const name of ['application','allocation','examination','results','notifications']) {
    checks.push(await get(name + '/audit'));
  }
  const ownerLogin = await request.post('/api/application/login',{data:{email:fixture.email,password}});
  const otherLogin = await request.post('/api/application/login',{data:{email:'candidate@demo.pariksha.test',password}});
  expect(ownerLogin.ok()).toBe(true);
  expect(otherLogin.ok()).toBe(true);
  const owner = { authorization:'Bearer ' + (await ownerLogin.json()).token };
  const other = { authorization:'Bearer ' + (await otherLogin.json()).token };
  for (const path of ['/api/application/applications/' + fixture.candidateId,'/api/examination/sheets/' + fixture.sheetId + '/image']) {
    expect((await request.get(path,{headers:owner})).ok()).toBe(true);
    expect((await request.get(path,{headers:other})).status()).toBe(404);
  }
  const evidence = Object.assign({}, ...checks.map(check => check.checks),{I10:true});
  expect(Object.values(evidence).every(Boolean)).toBe(true);
  console.log(JSON.stringify({
    batch, killedWorker: recovered!.crashedBy, replacementWorker: recovered!.worker,
    cardsCompleted: recovered!.cursor, invariants: evidence,
  }));
  await slide('Live invariant checks',Object.entries(evidence).map(([name,value]) => name + '  '+ (value ? 'PASS' : 'FAIL')).join('\n'));
  await page.waitForTimeout(7000);
});
