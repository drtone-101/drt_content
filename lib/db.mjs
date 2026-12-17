import pg from 'pg';

// Keep values in the same shape as the browser store (core.js).
pg.types.setTypeParser(1082, (v) => v);                              // date → 'YYYY-MM-DD'
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString());      // timestamptz → ISO string
pg.types.setTypeParser(20, (v) => Number(v));                        // bigint → number

let pool;
export function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.PG_POOL_MAX) || 3, idleTimeoutMillis: 10000 });
  }
  return pool;
}
