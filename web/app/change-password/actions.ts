'use server';

import { redirect } from 'next/navigation';
import { record } from '@/lib/audit';
import { checkPassword, MIN_LENGTH } from '@/lib/auth/password';
import { clientAddress, getStaff, HOME } from '@/lib/auth/staff';
import { transaction } from '@/lib/db';

export type ChangeState = { error?: 'wrong' | 'short' | 'long' | 'same' | 'mismatch' };

export async function changePassword(_: ChangeState, form: FormData): Promise<ChangeState> {
  const staff = await getStaff();
  if (!staff) redirect('/sign-in');

  const current = String(form.get('current') ?? '');
  const next = String(form.get('next') ?? '');
  if (next !== String(form.get('again') ?? '')) return { error: 'mismatch' };
  if ([...next].length < MIN_LENGTH) return { error: 'short' };
  if (Buffer.byteLength(next) > 72) return { error: 'long' }; // bcrypt ignores the rest
  if (next === current || next.toUpperCase() === staff.staffId) return { error: 'same' };
  const address = await clientAddress();
  if (!(await checkPassword(staff.staffId, current, address)).ok) return { error: 'wrong' };

  await transaction(async (sql) => {
    await sql`UPDATE users SET password_hash = crypt(${next}, gen_salt('bf', 12)), must_change_password = false
              WHERE id = ${staff.id}`;
    await sql`UPDATE sessions SET revoked_at = now()
              WHERE user_id = ${staff.id} AND id <> ${staff.sessionId} AND revoked_at IS NULL`;
    await record(sql, { actor: staff, action: 'password_changed', target: staff.staffId, address });
  });
  redirect(HOME[staff.role]);
}
