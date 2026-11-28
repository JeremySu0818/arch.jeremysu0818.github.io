import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 120000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', headless: true },
  webServer: {
    command: 'npm run dev',
    env: { PAGES_MODE: '1' },
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
