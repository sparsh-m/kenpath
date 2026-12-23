import postgres from 'postgres';

const globalForDb = globalThis as unknown as {
  sql?: postgres.Sql;
  auditorSql?: postgres.Sql;
  qaSql?: postgres.Sql;
};

/** Created on first use, so the app can be built without a database. */
export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  return (globalForDb.sql ??= postgres(url));
}

/** Runs `work` in one transaction. */
export function transaction<T>(work: (sql: postgres.Sql) => Promise<T>) {
  return db().begin((tx) => work(tx as unknown as postgres.Sql)) as Promise<T>;
}

/** Connects as the database user that can only read the audit log. */
export function auditorDb() {
  const url = process.env.AUDITOR_DATABASE_URL;
  if (!url) throw new Error('AUDITOR_DATABASE_URL is not set');
  return (globalForDb.auditorSql ??= postgres(url));
}

/** Connects as the read-only, RLS-enforced Ward Officer Q&A database role (X11, T5, D85). */
export function qaDb() {
  const url = process.env.QA_DATABASE_URL;
  if (!url) throw new Error('QA_DATABASE_URL is not set');
  return (globalForDb.qaSql ??= postgres(url));
}

/**
 * Runs a READ ONLY, time-limited, ward-scoped query as `wardpravah_qa`.
 * Ward isolation is enforced by PostgreSQL RLS via `app.allowed_wards` (never by LLM prompts).
 */
export function qaQuery<T>(wards: string[], work: (sql: postgres.Sql) => Promise<T>, timeoutMs = 3000) {
  const cleanWards = wards.filter((w) => /^[A-Z0-9/]+$/.test(w));
  if (cleanWards.length === 0) {
    throw new Error('Ward Officer has no assigned wards');
  }
  const safeTimeout = Math.max(500, Math.min(10_000, Math.floor(timeoutMs)));
  return qaDb().begin('READ ONLY', async (tx) => {
    const sql = tx as unknown as postgres.Sql;
    await sql`
      SELECT set_config('app.allowed_wards', ${cleanWards.join(',')}, true),
             set_config('statement_timeout', ${String(safeTimeout)}, true)`;
    return work(sql);
  }) as Promise<T>;
}
