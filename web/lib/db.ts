import postgres from 'postgres';

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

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
