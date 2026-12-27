import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests share one Postgres database: run files sequentially.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://fivediamonds:fivediamonds_dev_only@localhost:5442/fivediamonds_test',
      AUTH_SECRET: 'test-secret-test-secret-test-secret-0123456789',
      APP_ORIGIN: 'http://localhost:5173',
      MAIL_DRIVER: 'dev-mailbox',
      PAYMENT_PROVIDER: 'simulated',
      STORAGE_LOCAL_DIR: '.uploads/test',
      // Keep the verification flow covered so it can be switched back on (ADR-020).
      // The verification-off path is covered by the E2E coach sign-up flow.
      EMAIL_VERIFICATION_REQUIRED: 'true',
    },
  },
});
