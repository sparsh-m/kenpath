import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { db, transaction } from '@/lib/db';
import { ACCESS_COOKIE, verifyAccessToken } from './tokens';

// There is no message service yet: the code is shown on the screen. Anyone can then claim any
// number, so this is for demonstration only, and off unless switched on.
export const demoCodes = () => process.env.CITIZEN_DEMO_CODE === 'true';

const CODE_MINUTES = 5;
const MAX_TRIES = 5;
const RESEND_SECONDS = 30;

const hash = (phone: string, code: string) => createHash('sha256').update(`${phone}:${code}`).digest();

/** A 10-digit Indian mobile number, with or without +91, as +91XXXXXXXXXX. */
export function toPhone(input: string) {
  const digits = input.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '');
  return /^[6-9][0-9]{9}$/.test(digits) ? `+91${digits}` : null;
}

/** Returns the new code, or null if one was sent moments ago. */
export async function createCode(phone: string) {
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const rows = await db()`
    INSERT INTO otp_codes (phone, code_hash, expires_at)
    VALUES (${phone}, ${hash(phone, code)}, now() + make_interval(mins => ${CODE_MINUTES}))
    ON CONFLICT (phone) DO UPDATE
      SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = now()
      WHERE otp_codes.sent_at < now() - make_interval(secs => ${RESEND_SECONDS})
    RETURNING 1`;
  return rows.length ? code : null;
}

export type RedeemResult = { ok: true; userId: string } | { ok: false; dead: boolean };

/** Uses up the code and returns the citizen's user id, creating the account the first time. */
export function redeemCode(phone: string, code: string): Promise<RedeemResult> {
  return transaction(async (sql): Promise<RedeemResult> => {
    const [row] = await sql<{ code_hash: Buffer; attempts: number }[]>`
      UPDATE otp_codes SET attempts = attempts + 1
       WHERE phone = ${phone} AND expires_at > now() AND attempts < ${MAX_TRIES}
      RETURNING code_hash, attempts`;
    if (!row) return { ok: false, dead: true };
    if (!timingSafeEqual(row.code_hash, hash(phone, code))) {
      return { ok: false, dead: row.attempts >= MAX_TRIES };
    }
    await sql`DELETE FROM otp_codes WHERE phone = ${phone}`;
    await sql`INSERT INTO users (role, whatsapp_number) VALUES ('citizen', ${phone}) ON CONFLICT (whatsapp_number) DO NOTHING`;
    const [user] = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE whatsapp_number = ${phone} AND role = 'citizen' AND active`;
    return user?.id ? { ok: true, userId: user.id } : { ok: false, dead: true };
  });
}

export const getCitizen = cache(async () => {
  const token = await verifyAccessToken((await cookies()).get(ACCESS_COOKIE)?.value);
  if (!token) return null;
  const [row] = await db()<{ id: string; phone: string }[]>`
    SELECT u.id, u.whatsapp_number AS phone FROM users u JOIN sessions s ON s.user_id = u.id
     WHERE u.id = ${token.userId} AND s.id = ${token.sessionId}
       AND u.active AND u.role = 'citizen' AND s.revoked_at IS NULL AND s.expires_at > now()`;
  return row ? { ...row, sessionId: token.sessionId } : null;
});
