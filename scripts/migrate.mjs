import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url) {
  console.error('Error: DATABASE_URL (or POSTGRES_URL) is not set.');
  process.exit(1);
}

const dir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'db',
  'migrations',
);
const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

const client = new pg.Client({ connectionString: url });
let failed = false;
try {
  await client.connect();
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), 'utf8');
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`failed ${file}: ${err?.message ?? 'unknown error'}`);
      failed = true;
      break;
    }
  }
  if (!failed) console.log(`done (${files.length} file(s))`);
} catch (err) {
  console.error(`Migration error: ${err?.code ?? err?.message ?? 'unknown'}`);
  failed = true;
} finally {
  await client.end().catch(() => {});
}
process.exit(failed ? 1 : 0);
