import { isIP } from 'node:net';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { ACCESS_COOKIE, verifyAccessToken } from './tokens';

export type Role = 'complaint_officer' | 'field_officer' | 'ward_officer' | 'administrator';

export const HOME: Record<Role, string> = {
  complaint_officer: '/complaint-officer',
  field_officer: '/field-officer',
  ward_officer: '/ward-officer',
  administrator: '/admin',
};

export type Staff = {
  id: string;
  sessionId: string;
  staffId: string;
  name: string;
  role: Role;
  mustChangePassword: boolean;
  wards: { code: string; name: string }[];
};

/**
 * The signed-in staff member, read from the database on every request, so a deactivation,
 * reset or sign-out takes effect at once and not when the access token runs out.
 */
export const getStaff = cache(async (): Promise<Staff | null> => {
  const token = await verifyAccessToken((await cookies()).get(ACCESS_COOKIE)?.value);
  if (!token) return null;
  const sql = db();
  const [row] = await sql<Omit<Staff, 'wards' | 'sessionId'>[]>`
    SELECT u.id, u.staff_id AS "staffId", u.name, u.role, u.must_change_password AS "mustChangePassword"
      FROM users u JOIN sessions s ON s.user_id = u.id
     WHERE u.id = ${token.userId} AND s.id = ${token.sessionId}
       AND u.active AND NOT u.reset_required AND u.role <> 'citizen' AND s.revoked_at IS NULL AND s.expires_at > now()`;
  if (!row) return null;
  const wards = await sql<Staff['wards']>`
    SELECT w.code, w.name FROM user_wards uw JOIN wards w ON w.code = uw.ward
     WHERE uw.user_id = ${row.id} ORDER BY w.code`;
  return { ...row, sessionId: token.sessionId, wards: [...wards] };
});

/**
 * Every protected page and action starts here. A person with another role is sent to their
 * own home page. Case queries added later must also filter by the returned wards.
 */
export async function requireRole(role: Role) {
  const staff = await getStaff();
  if (!staff) redirect('/sign-in');
  if (staff.mustChangePassword) redirect('/change-password');
  if (staff.role !== role) redirect(HOME[staff.role]);
  return staff;
}

function validIp(raw: string | undefined): string | null {
  const candidate = raw?.trim();
  if (!candidate || candidate.length > 45) return null;
  return isIP(candidate) !== 0 ? candidate : null;
}

export async function clientAddress() {
  if (process.env.TRUST_PROXY !== 'true') return 'unknown';
  const h = await headers();
  // The last entry is the one added by the nearest trusted proxy.
  const forwarded = validIp(h.get('x-forwarded-for')?.split(',').at(-1));
  if (forwarded) return forwarded;
  return validIp(h.get('x-real-ip') ?? undefined) ?? 'unknown';
}
