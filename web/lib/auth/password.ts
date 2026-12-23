import { randomBytes } from 'node:crypto';
import { record } from '@/lib/audit';
import { transaction } from '@/lib/db';

export const MAX_FAILED_ATTEMPTS = 5;
export const MIN_LENGTH = 10;
const ADDRESS_LIMIT = 30; // failures from one address in 15 minutes

export type Check = { ok: true; userId: string; mustChange: boolean } | { ok: false; reason: 'wrong' | 'address' };

/**
 * Checks a staff password and keeps the count of wrong tries. The fifth wrong one in a row
 * blocks the password until the administrator resets it. A right one sets the count to zero.
 */
export function checkPassword(staffId: string, password: string, address: string): Promise<Check> {
  return transaction(async (sql): Promise<Check> => {
    await sql`DELETE FROM sign_in_failures WHERE at < now() - interval '15 minutes'`;
    const [{ failures }] = await sql<{ failures: number }[]>`
      SELECT count(*)::int AS failures FROM sign_in_failures WHERE address = ${address}`;
    if (failures >= ADDRESS_LIMIT) return { ok: false, reason: 'address' };

    const [user] = await sql<
      { id: string; matches: boolean; usable: boolean; must_change_password: boolean }[]
    >`
      SELECT id, password_hash = crypt(${password}, password_hash) AS matches,
             active AND NOT reset_required AS usable, must_change_password
        FROM users WHERE staff_id = ${staffId} AND role <> 'citizen'
         FOR UPDATE`;
    // An unknown ID takes as long as a known one, so timing does not show which IDs exist.
    if (!user) await sql`SELECT crypt(${password}, gen_salt('bf', 12))`;

    if (user?.usable && user.matches) {
      await sql`UPDATE users SET failed_attempts = 0 WHERE id = ${user.id}`;
      return { ok: true, userId: user.id, mustChange: user.must_change_password };
    }
    await sql`INSERT INTO sign_in_failures (address) VALUES (${address})`;
    let blocked = false;
    if (user?.usable) {
      [{ blocked }] = await sql<{ blocked: boolean }[]>`
        UPDATE users SET failed_attempts = failed_attempts + 1,
               reset_required = failed_attempts + 1 >= ${MAX_FAILED_ATTEMPTS}
         WHERE id = ${user.id} RETURNING reset_required AS blocked`;
    }
    // What was typed as an unknown ID is not kept: it may be a password typed in the wrong box.
    const actor = user ? { id: user.id, staffId } : null;
    await record(sql, { actor, action: user && !user.usable ? 'sign_in_refused' : 'wrong_password', address });
    if (blocked) {
      await sql`UPDATE sessions SET revoked_at = now() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
      await record(sql, { actor, action: 'account_blocked', target: staffId, address });
    }
    return { ok: false, reason: 'wrong' };
  });
}

export function temporaryPassword() {
  return randomBytes(12).toString('base64url');
}
