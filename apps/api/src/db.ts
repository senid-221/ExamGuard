import pg from 'pg';
const { Pool } = pg;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.DB_POOL_SIZE ?? 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000
});
pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error', error));

// Platform-wide queries use a separate least-privilege database login. This role
// receives EXECUTE only on audited platform functions, never direct tenant table access.
export const platformPool = process.env.PLATFORM_DATABASE_URL
  ? new Pool({
      connectionString: process.env.PLATFORM_DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
      max: 2,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000
    })
  : null;
platformPool?.on('error', (error) => console.error('Unexpected platform database pool error', error));

export async function withTenant<T>(
  institutionId: string | null,
  work: (client: pg.PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.institution_id', $1, true)", [institutionId ?? '']);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
