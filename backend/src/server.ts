import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDb, runMigrations } from './db/client.js';
import { seedBaseData } from './db/seedData.js';

await runMigrations();
// A fresh local database gets the admin and catalog so the platform is usable immediately.
if (!env.isProduction) await seedBaseData();

const server = createApp().listen(env.PORT, () => {
  console.log(`Teeth Lab API  http://localhost:${env.PORT}/api/v1`);
  console.log(`Swagger UI     http://localhost:${env.PORT}/api/docs`);
  console.log(`Database       ${env.DATABASE_URL ? 'PostgreSQL' : `embedded (PGlite) at ${env.pgliteDir}`}`);
  if (env.stripeMock) console.log('Payments       local mock checkout (no STRIPE_SECRET_KEY)');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  });
}
