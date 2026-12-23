import { createHash, randomBytes } from 'node:crypto';
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';
import { SESSION_SECONDS, signAccessToken } from './tokens';

// Two requests sent together may carry the same refresh token. Within this window
// the second one is let through instead of being treated as a stolen token.
const REUSE_GRACE_SECONDS = 10;
const CLEANUP_INTERVAL_MS = 60_000;

const globalForSessionCleanup = globalThis as unknown as {
  __wardpravahLastSessionCleanup?: number;
  __wardpravahSessionCleanupRunning?: boolean;
};

export type Tokens = { access: string; refresh: string | null; expires: Date };

const hash = (token: string) => createHash('sha256').update(token).digest();

function pruneExpiredSessions() {
  const now = Date.now();
  if (
    globalForSessionCleanup.__wardpravahSessionCleanupRunning ||
    now - (globalForSessionCleanup.__wardpravahLastSessionCleanup ?? 0) < CLEANUP_INTERVAL_MS
  ) {
    return;
  }
  globalForSessionCleanup.__wardpravahLastSessionCleanup = now;
  globalForSessionCleanup.__wardpravahSessionCleanupRunning = true;
  void db()`DELETE FROM sessions WHERE expires_at < now()`
    .catch((err) => {
      console.error('sessions cleanup failed:', err instanceof Error ? err.message : err);
    })
    .finally(() => {
      globalForSessionCleanup.__wardpravahSessionCleanupRunning = false;
    });
}

export async function createSession(userId: string, address: string, staffId?: string): Promise<Tokens> {
  pruneExpiredSessions();
  const refresh = randomBytes(32).toString('base64url');
  const session = await transaction(async (sql) => {
    const [row] = await sql<{ id: string; expires_at: Date }[]>`
      INSERT INTO sessions (user_id, expires_at)
      VALUES (${userId}, now() + make_interval(secs => ${SESSION_SECONDS}))
      RETURNING id, expires_at`;
    await sql`INSERT INTO refresh_tokens (token_hash, session_id) VALUES (${hash(refresh)}, ${row.id})`;
    const actorStaffId =
      staffId ??
      (await sql<{ staff_id: string }[]>`SELECT coalesce(staff_id, 'citizen') AS staff_id FROM users WHERE id = ${userId}`)[0]
        .staff_id;
    await record(sql, { actor: { id: userId, staffId: actorStaffId }, action: 'signed_in', address });
    return row;
  });
  return { access: await signAccessToken(userId, session.id, session.expires_at), refresh, expires: session.expires_at };
}

/** Exchanges a refresh token for new tokens. Returns null when the person must sign in again. */
export function renewSession(token: string): Promise<Tokens | null> {
  return transaction(async (sql) => {
    const [row] = await sql<
      { session_id: string; user_id: string; staff_id: string; expires_at: Date; spent: boolean; in_grace: boolean }[]
    >`
      SELECT s.id AS session_id, s.user_id, coalesce(u.staff_id, 'citizen') AS staff_id, s.expires_at,
             r.used_at IS NOT NULL AS spent,
             coalesce(r.used_at > now() - make_interval(secs => ${REUSE_GRACE_SECONDS}), false) AS in_grace
        FROM refresh_tokens r
        JOIN sessions s ON s.id = r.session_id
        JOIN users u ON u.id = s.user_id
       WHERE r.token_hash = ${hash(token)} AND s.revoked_at IS NULL AND s.expires_at > now()
         AND u.active AND NOT u.reset_required
         FOR UPDATE OF r, s`;
    if (!row) return null;

    if (row.spent && !row.in_grace) {
      await sql`UPDATE sessions SET revoked_at = now() WHERE id = ${row.session_id}`;
      await record(sql, { actor: { id: row.user_id, staffId: row.staff_id }, action: 'token_reused' });
      return null;
    }

    let refresh: string | null = null;
    if (!row.spent) {
      refresh = randomBytes(32).toString('base64url');
      await sql`UPDATE refresh_tokens SET used_at = now() WHERE token_hash = ${hash(token)}`;
      await sql`INSERT INTO refresh_tokens (token_hash, session_id) VALUES (${hash(refresh)}, ${row.session_id})`;
    }
    const access = await signAccessToken(row.user_id, row.session_id, row.expires_at);
    return { access, refresh, expires: row.expires_at };
  });
}

export function endSession(refreshToken: string | undefined, sessionId: string | undefined, address: string) {
  return transaction(async (sql) => {
    const token = refreshToken ? hash(refreshToken) : null;
    const ended = await sql<{ id: string; staff_id: string }[]>`
      UPDATE sessions s SET revoked_at = now() FROM users u
       WHERE u.id = s.user_id AND s.revoked_at IS NULL
         AND (s.id = ${sessionId ?? null} OR s.id = (SELECT session_id FROM refresh_tokens WHERE token_hash = ${token}))
      RETURNING u.id, coalesce(u.staff_id, 'citizen') AS staff_id`;
    for (const user of ended) {
      await record(sql, { actor: { id: user.id, staffId: user.staff_id }, action: 'signed_out', address });
    }
  });
}
