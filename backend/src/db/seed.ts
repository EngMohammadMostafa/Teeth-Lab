import { closeDb, runMigrations } from './client.js';
import { DEMO_ACCOUNTS, seedBaseData } from './seedData.js';

await runMigrations();
const seeded = await seedBaseData();
console.log(
  seeded
    ? `Seeded. Accounts: ${Object.values(DEMO_ACCOUNTS).join(', ')} (password: SEED_PASSWORD in .env.example)`
    : 'Database already contains an admin; nothing to seed.',
);
await closeDb();
