import postgres from 'postgres';

const globalForDb = globalThis as unknown as { sql?: postgres.Sql; auditorSql?: postgres.Sql };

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
