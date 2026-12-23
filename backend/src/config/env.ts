import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
/** backend/ directory, valid both from src/config and dist/config */
export const BACKEND_ROOT = path.resolve(here, '../..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

dotenv.config({ path: path.join(BACKEND_ROOT, '.env'), quiet: true });

const DEV_ACCESS = 'dev-access-secret-change-me';
const DEV_REFRESH = 'dev-refresh-secret-change-me';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().default('./data/pglite'),
  JWT_ACCESS_SECRET: z.string().min(16).default(DEV_ACCESS),
  JWT_REFRESH_SECRET: z.string().min(16).default(DEV_REFRESH),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  SEED_PASSWORD: z.string().min(8).default('TeethLab@2026'),
});

const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.parse(raw);

if (parsed.NODE_ENV === 'production') {
  if (parsed.JWT_ACCESS_SECRET === DEV_ACCESS || parsed.JWT_REFRESH_SECRET === DEV_REFRESH) {
    throw new Error('Set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET before running in production');
  }
  if (!parsed.STRIPE_SECRET_KEY || !parsed.STRIPE_WEBHOOK_SECRET) {
    throw new Error('STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are required in production');
  }
}

export const env = {
  ...parsed,
  isTest: parsed.NODE_ENV === 'test',
  isProduction: parsed.NODE_ENV === 'production',
  stripeMock: !parsed.STRIPE_SECRET_KEY,
  pgliteDir: parsed.PGLITE_DIR === 'memory' ? 'memory' : path.resolve(BACKEND_ROOT, parsed.PGLITE_DIR),
  uploadDir: path.resolve(BACKEND_ROOT, parsed.UPLOAD_DIR),
};
