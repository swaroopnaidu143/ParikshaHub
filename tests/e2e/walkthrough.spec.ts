import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

type Fixture = { email: string; currentRevision: number; revisionReason?: string; oldSelection: string; oldCard: string };

test('record the verified candidate and department result walkthrough', async ({ page }) => {
  test.setTimeout(90_000);
  const source = process.env.WALKTHROUGH_FIXTURE;
  test.skip(!source, 'Set WALKTHROUGH_FIXTURE to a completed live scenario fixture');
  if (!source) throw new Error('Missing walkthrough fixture');
  const fixture = JSON.parse(readFileSync(source, 'utf8')) as Fixture;
  const revisionReason = fixture.revisionReason ?? 'Question 1 option corrected';
  const hold = () => page.waitForTimeout(1500);
  const login = async (email: string) => {
    await page.goto('/');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill('ParikshaDemo2026!');
    await page.getByRole('button', { name: 'Sign in' }).click();
  };

  await login(fixture.email);
  await expect(page.getByRole('heading', { name: 'Candidate portal' })).toBeVisible();
  await expect(page.getByText(/^(Paid|Waived)$/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  expect((await download).suggestedFilename()).toMatch(/^admit-card-v[0-9]+\.pdf$/);
  await hold();
  await page.getByRole('link', { name: 'Verify admit card' }).click();
  await expect(page.getByRole('status')).toHaveText('Valid');
  await hold();
  await page.goto('/verify/card/' + fixture.oldCard);
  await expect(page.getByRole('alert')).toHaveText('Admit card is invalid');
  await hold();
  await page.getByRole('link', { name: 'Return to portal' }).click();
  await page.getByText('Revision history').click();
  await expect(page.getByText('Revision ' + fixture.currentRevision + ' · ' + revisionReason).first()).toBeVisible();
  await hold();
  await page.goto('/verify/selection/' + fixture.oldSelection);
  await expect(page.getByRole('alert')).toHaveText('Selection is invalid');
  await hold();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await login('department@demo.pariksha.test');
  await expect(page.getByRole('heading', { name: 'Recruiting department' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByLabel('Operation result')).toContainText(revisionReason, { timeout: 20_000 });
  await hold();
});
