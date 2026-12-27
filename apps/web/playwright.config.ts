import { defineConfig, devices } from '@playwright/test';

// Starts its own copy of the site on its own ports and its own database (fivediamonds_e2e), which it wipes and
// reseeds. The seed refuses any other database, so the site's data is never touched.
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? 'postgres://fivediamonds:fivediamonds_dev_only@localhost:5442/fivediamonds_e2e';
const [web, api] = [5273, 4100];
const baseURL = `http://localhost:${web}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  // The homepage's Facebook box stays offline: tests must not depend on it.
  use: { baseURL, trace: 'retain-on-failure', launchOptions: { args: ['--host-resolver-rules=MAP *.facebook.com ~NOTFOUND'] } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
  webServer: {
    command: `npm run db:seed:e2e -w @fd/api && npx concurrently "npm run dev -w @fd/api" "npm run dev -w @fd/web -- --port ${web}"`,
    cwd: '../..',
    env: { DATABASE_URL, API_PORT: String(api), APP_ORIGIN: baseURL, STORAGE_LOCAL_DIR: '.uploads/e2e' },
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
