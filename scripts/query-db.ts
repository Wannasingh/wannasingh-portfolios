// Usage: infisical run --env=dev -- npx tsx scripts/query-db.ts
import { closeDb, queryRows } from '../src/app/lib/mariadb-client';

async function run() {
  try {
    const rows = await queryRows('SELECT `id`, `title`, `category` FROM `projects`', [], 'primary');
    console.log('--- PROJECTS IN DATABASE ---');
    console.log(JSON.stringify(rows, null, 2));
  } catch (err) {
    console.error('Error querying database:', err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}

run();
