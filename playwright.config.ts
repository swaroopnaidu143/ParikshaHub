import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8097',
    video: process.env.RECORD_VIDEO === '1' ? 'on' : 'off',
    trace: 'retain-on-failure',
    channel: process.env.PLAYWRIGHT_CHANNEL,
  },
  reporter: 'list',
  workers: 1,
});
