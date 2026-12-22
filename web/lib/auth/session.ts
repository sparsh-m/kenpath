import { createHash, randomBytes } from 'node:crypto';
import { db, transaction } from '@/lib/db';
import { SESSION_SECONDS, signAccessToken } from './tokens';

// Two requests sent together may carry the same refresh token. Within this window
// the second one is let through instead of being treated as a stolen token.
const REUSE_GRACE_SECONDS = 10;

export type Tokens = { access: string; refresh: string | null; expires: Date };

const hash = (token: string) => createHash('sha256').update(token).digest();

export async function createSession(userId: string): Promise<Tokens> {
  const refresh = randomBytes(32).toString('base64url');
  const session = await transaction(async (sql) => {
    await sql`DELETE FROM sessions WHERE expires_at < now()`;
    const [row] = await sql<{ id: string; expires_at: Date }[]>`
      INSERT INTO sessions (user_id, expires_at)
      VALUES (${userId}, now() + make_interval(secs => ${SESSION_SECONDS}))
      RETURNING id, expires_at`;
    await sql`INSERT INTO refresh_tokens (token_hash, session_id) VALUES (${hash(refresh)}, ${row.id})`;
    return row;
  });
  return { access: await signAccessToken(userId, session.id, session.expires_at), refresh, expires: session.expires_at };
}

/** Exchanges a refresh token for new tokens. Returns null when the person must sign in again. */
export function renewSession(token: string): Promise<Tokens | null> {
  return transaction(async (sql) => {
    const [row] = await sql<
      { session_id: string; user_id: string; expires_at: Date; spent: boolean; in_grace: boolean }[]
    >`
      SELECT s.id AS session_id, s.user_id, s.expires_at,
             r.used_at IS NOT NULL AS spent,
             coalesce(r.used_at > now() - make_interval(secs => ${REUSE_GRACE_SECONDS}), false) AS in_grace
        FROM refresh_tokens r
        JOIN sessions s ON s.id = r.session_id
        JOIN users u ON u.id = s.user_id
       WHERE r.token_hash = ${hash(token)} AND s.revoked_at IS NULL AND s.expires_at > now() AND u.active
         FOR UPDATE OF r, s`;
    if (!row) return null;

    if (row.spent && !row.in_grace) {
      await sql`UPDATE sessions SET revoked_at = now() WHERE id = ${row.session_id}`;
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

export async function endSession(refreshToken: string | undefined, sessionId: string | undefined) {
  const sql = db();
  if (sessionId) await sql`UPDATE sessions SET revoked_at = now() WHERE id = ${sessionId} AND revoked_at IS NULL`;
  if (refreshToken) {
    await sql`UPDATE sessions SET revoked_at = now() WHERE revoked_at IS NULL AND id =
      (SELECT session_id FROM refresh_tokens WHERE token_hash = ${hash(refreshToken)})`;
  }
}
