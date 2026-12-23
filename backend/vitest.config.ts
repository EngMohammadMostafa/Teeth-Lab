import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Embedded in-memory database and a throw-away upload folder.
    env: {
      NODE_ENV: 'test',
      PGLITE_DIR: 'memory',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
      UPLOAD_DIR: path.join(os.tmpdir(), `teethlab-test-uploads-${process.pid}`),
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
    },
  },
});
