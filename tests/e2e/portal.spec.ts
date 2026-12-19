import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('candidate creates an account and submits an accommodated application', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Register as a candidate' }).click();
  await page.getByLabel('Email address').fill('browser-' + randomUUID() + '@demo.pariksha.test');
  await page.getByLabel('Password').fill('ParikshaDemo2026!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Candidate portal' })).toBeVisible();
  await page.getByLabel('Date of birth').fill('1999-01-20');
  await page.getByLabel('Accessible room').check();
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(page.getByText('Your update was saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay ₹500' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('board user inspects the demo examination slots', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email address').fill('board@demo.pariksha.test');
  await page.getByLabel('Password').fill('ParikshaDemo2026!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Board administration' })).toBeVisible();
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByLabel('Operation result')).toContainText('Day 1 AM');
});
