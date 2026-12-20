import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error('Environment variable DATABASE_URL is required');
}

const wantsSsl = /sslmode=(require|verify-ca|verify-full)/.test(databaseUrl) || process.env.PGSSLMODE === 'require';
const connectionString = wantsSsl
  ? databaseUrl.replace(/([?&])sslmode=[^&]*/g, '$1').replace(/[?&]$/, '')
  : databaseUrl;

export const pool = new Pool({
  connectionString,
  ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
});

export type Queryable = {
  query: <T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => Promise<QueryResult<T>>;
};

export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
