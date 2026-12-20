import crypto from 'crypto';
import { pool } from './db';

async function ensureSecret(name: string, envName: string) {
  const existing = process.env[envName]?.trim() || '';
  if (existing.length >= 32) return;
  const stored = await pool.query<{ value: string }>('SELECT value FROM app_secrets WHERE name = $1', [name]);
  if (stored.rowCount && stored.rows[0].value.length >= 32) {
    process.env[envName] = stored.rows[0].value;
    return;
  }
  const value = crypto.randomBytes(48).toString('hex');
  await pool.query(
    `INSERT INTO app_secrets (name, value) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET value = app_secrets.value
     RETURNING value`,
    [name, value],
  );
  const saved = await pool.query<{ value: string }>('SELECT value FROM app_secrets WHERE name = $1', [name]);
  process.env[envName] = saved.rows[0].value;
}

export async function ensureRuntimeSecrets() {
  await ensureSecret('jwt_access', 'JWT_ACCESS_SECRET');
  await ensureSecret('jwt_refresh', 'JWT_REFRESH_SECRET');
}
