import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';

function createAdminPool(): Pool {
  if (process.env.SQL_HOST) {
    return new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_ADMIN_USER || process.env.SQL_USER,
      password: process.env.SQL_ADMIN_PASSWORD || process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ssl: false,
    });
  }
  if (process.env.DATABASE_URL) {
    return new Pool({ connectionString: process.env.DATABASE_URL });
  }
  throw new Error('Database configuration missing.');
}

async function main() {
  const pool = createAdminPool();
  const sqlPath = resolve(process.cwd(), 'migrations/0001_phase2_workflow_and_immutability.sql');
  const sqlText = readFileSync(sqlPath, 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sqlText);
    await client.query('COMMIT');
    console.log('Applied Phase 2 immutability guards and status constraint cleanly.');

    const triggers = await client.query(`
      SELECT tgname, tgrelid::regclass::text AS table_name
      FROM pg_trigger
      WHERE NOT tgisinternal
      ORDER BY table_name, tgname
    `);
    console.table(triggers.rows);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed to apply Phase 2 guards:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
