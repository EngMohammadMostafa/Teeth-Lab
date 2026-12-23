import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { BACKEND_ROOT, env } from '../config/env.js';
import * as schema from './schema.js';

/** Common type for the pool, the embedded engine and transactions. */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

// Migrations are plain SQL kept next to the sources; dist/ builds read them from src/.
const migrationsFolder = path.join(BACKEND_ROOT, 'src/db/migrations');

let closeFn: () => Promise<void> = async () => {};
let migrateFn: () => Promise<void> = async () => {};

function create(): DB {
  if (env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
    const database = drizzlePg(pool, { schema });
    closeFn = () => pool.end();
    migrateFn = () => migratePg(database, { migrationsFolder });
    return database as unknown as DB;
  }
  let client: PGlite;
  if (env.pgliteDir === 'memory') {
    client = new PGlite();
  } else {
    fs.mkdirSync(env.pgliteDir, { recursive: true });
    client = new PGlite(env.pgliteDir);
  }
  const database = drizzlePglite(client, { schema });
  closeFn = () => client.close();
  migrateFn = () => migratePglite(database, { migrationsFolder });
  return database as unknown as DB;
}

export const db: DB = create();
export const runMigrations = () => migrateFn();
export const closeDb = () => closeFn();
