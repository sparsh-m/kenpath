import { randomBytes } from 'node:crypto';
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';

export const MAX_FAILED_ATTEMPTS = 5;
export const MIN_LENGTH = 10;
const ADDRESS_LIMIT = 30; // failures from one address in 15 minutes
const CLEANUP_INTERVAL_MS = 60_000;

const globalForAuthCleanup = globalThis as unknown as {
  __wardpravahLastFailureCleanup?: number;
  __wardpravahFailureCleanupRunning?: boolean;
};

export type Check = { ok: true; userId: string; mustChange: boolean } | { ok: false; reason: 'wrong' | 'address' };

/** Throttled, non-blocking pruning of expired sign-in failure rows (at most once per 60 s). */
export function pruneExpiredSignInFailures() {
  const now = Date.now();
  if (
    globalForAuthCleanup.__wardpravahFailureCleanupRunning ||
    now - (globalForAuthCleanup.__wardpravahLastFailureCleanup ?? 0) < CLEANUP_INTERVAL_MS
  ) {
    return;
  }
  globalForAuthCleanup.__wardpravahLastFailureCleanup = now;
  globalForAuthCleanup.__wardpravahFailureCleanupRunning = true;
  void db()`DELETE FROM sign_in_failures WHERE at < now() - interval '15 minutes'`
    .catch((err) => {
      console.error('sign_in_failures cleanup failed:', err instanceof Error ? err.message : err);
    })
    .finally(() => {
      globalForAuthCleanup.__wardpravahFailureCleanupRunning = false;
    });
}

/**
 * Checks a staff password and keeps the count of wrong tries. The fifth wrong one in a row
 * blocks the password until the administrator resets it. A right one sets the count to zero.
 * Password verification runs outside any row lock or transaction so concurrent logins do not serialize.
 */
export async function checkPassword(staffId: string, password: string, address: string): Promise<Check> {
  const sql = db();
  pruneExpiredSignInFailures();

  const [{ failures }] = await sql<{ failures: number }[]>`
    SELECT count(*)::int AS failures
      FROM sign_in_failures
     WHERE address = ${address} AND at > now() - interval '15 minutes'`;
  if (failures >= ADDRESS_LIMIT) return { ok: false, reason: 'address' };

  const [user] = await sql<
    {
      id: string;
      password_hash: string;
      usable: boolean;
      must_change_password: boolean;
      failed_attempts: number;
    }[]
  >`
    SELECT id, password_hash, active AND NOT reset_required AS usable,
           must_change_password, failed_attempts
      FROM users
     WHERE staff_id = ${staffId} AND role <> 'citizen'`;

  // An unknown ID takes as long as a known one, so timing does not show which IDs exist.
  let matches = false;
  if (user) {
    const [verified] = await sql<{ matches: boolean }[]>`
      SELECT ${user.password_hash} = crypt(${password}, ${user.password_hash}) AS matches`;
    matches = Boolean(verified?.matches);
  } else {
    await sql`SELECT crypt(${password}, gen_salt('bf', 12))`;
  }

  if (user?.usable && matches) {
    if (user.failed_attempts === 0) {
      const [stillValid] = await sql<{ must_change_password: boolean }[]>`
        SELECT must_change_password
          FROM users
         WHERE id = ${user.id}
           AND active AND NOT reset_required
           AND password_hash = ${user.password_hash}
           AND failed_attempts = 0`;
      if (stillValid) {
        return { ok: true, userId: user.id, mustChange: stillValid.must_change_password };
      }
    }
    const resetResult = await transaction(async (tx) => {
      const [locked] = await tx<{ must_change_password: boolean }[]>`
        SELECT must_change_password
          FROM users
         WHERE id = ${user.id}
           AND active AND NOT reset_required
           AND password_hash = ${user.password_hash}
           FOR UPDATE`;
      if (!locked) return null;
      await tx`UPDATE users SET failed_attempts = 0 WHERE id = ${user.id}`;
      return { ok: true as const, userId: user.id, mustChange: locked.must_change_password };
    });
    if (resetResult) return resetResult;
  }

  return transaction(async (tx): Promise<Check> => {
    await tx`INSERT INTO sign_in_failures (address) VALUES (${address})`;
    let blocked = false;
    let actor: { id: string; staffId: string } | null = null;
    let refused = false;
    if (user) {
      const [locked] = await tx<{ id: string; usable: boolean }[]>`
        SELECT id, active AND NOT reset_required AS usable
          FROM users
         WHERE id = ${user.id}
           FOR UPDATE`;
      if (locked) {
        actor = { id: locked.id, staffId };
        if (locked.usable && !matches) {
          [{ blocked }] = await tx<{ blocked: boolean }[]>`
            UPDATE users SET failed_attempts = failed_attempts + 1,
                   reset_required = failed_attempts + 1 >= ${MAX_FAILED_ATTEMPTS}
             WHERE id = ${locked.id} RETURNING reset_required AS blocked`;
        } else {
          refused = true;
        }
      }
    }
    // What was typed as an unknown ID is not kept: it may be a password typed in the wrong box.
    await record(tx, { actor, action: refused ? 'sign_in_refused' : 'wrong_password', address });
    if (blocked && actor) {
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${actor.id} AND revoked_at IS NULL`;
      await record(tx, { actor, action: 'account_blocked', target: staffId, address });
    }
    return { ok: false, reason: 'wrong' };
  });
}

export function temporaryPassword() {
  return randomBytes(12).toString('base64url');
}
