import { closeDb, runMigrations } from './client.js';

await runMigrations();
console.log('Migrations applied');
await closeDb();
