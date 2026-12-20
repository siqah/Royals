import fs from 'fs';
import path from 'path';
import { pool } from './db';

export async function migrate(): Promise<void> {
  const dir = [
    path.resolve(process.cwd(), 'migrations'),
    path.resolve(process.cwd(), 'backend/migrations'),
    path.resolve(__dirname, '../migrations'),
  ].find((candidate) => fs.existsSync(candidate));
  if (!dir) throw new Error('Migrations folder not found');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const existing = await pool.query('SELECT 1 FROM schema_migrations WHERE id = $1', [file]);
    if (existing.rowCount) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await pool.query('BEGIN');
    try {
      await pool.query(sql);
      await pool.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
      await pool.query('COMMIT');
    } catch (error) {
      await pool.query('ROLLBACK');
      throw error;
    }
  }
}

if (require.main === module) {
  migrate()
    .then(() => {
      console.log('Migrations applied');
      return pool.end();
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'Migration failed');
      process.exit(1);
    });
}
