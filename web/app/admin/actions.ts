'use server';

import { revalidatePath } from 'next/cache';
import { temporaryPassword } from '@/lib/auth/password';
import { requireRole, type Role } from '@/lib/auth/staff';
import { transaction } from '@/lib/db';

export type AdminState = {
  error?: 'invalid' | 'taken' | 'self';
  created?: { staffId: string; password: string };
};

const ROLES: Role[] = ['complaint_officer', 'field_officer', 'ward_officer', 'administrator'];

export async function createStaff(_: AdminState, form: FormData): Promise<AdminState> {
  await requireRole('administrator');
  const role = String(form.get('role')) as Role;
  const staffId = String(form.get('staffId') ?? '').trim().toUpperCase();
  const name = String(form.get('name') ?? '').trim();
  const department = role === 'field_officer' ? String(form.get('department') ?? '') : null;
  const wards = role === 'administrator' ? [] : form.getAll('wards').map(String);
  if (!ROLES.includes(role) || !/^[A-Z0-9]{3,16}$/.test(staffId) || !name || name.length > 100) return { error: 'invalid' };
  if (role !== 'administrator' && wards.length === 0) return { error: 'invalid' };
  if (role === 'field_officer' && !department) return { error: 'invalid' };

  const password = temporaryPassword();
  try {
    await transaction(async (sql) => {
      // A field officer's designation follows from the department.
      const designation =
        role === 'field_officer'
          ? sql`(SELECT field_designation FROM departments WHERE code = ${department} AND NOT outside_agency)`
          : sql`${role === 'ward_officer' ? 'assistant_commissioner' : role}::designation_code`;
      const [user] = await sql<{ id: string }[]>`
        INSERT INTO users (role, name, staff_id, password_hash, designation, department, must_change_password)
        VALUES (${role}, ${name}, ${staffId}, crypt(${password}, gen_salt('bf', 12)), ${designation}, ${department}, true)
        RETURNING id`;
      for (const ward of wards) await sql`INSERT INTO user_wards (user_id, ward) VALUES (${user.id}, ${ward})`;
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === '23505') return { error: 'taken' };
    if (code === '22P02' || code === '23514') return { error: 'invalid' }; // unknown ward or department
    throw error;
  }
  revalidatePath('/admin');
  return { created: { staffId, password } };
}

export async function updateStaff(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireRole('administrator');
  const id = String(form.get('id') ?? '');
  const task = String(form.get('task'));
  if (!/^\d+$/.test(id) || !['reset', 'deactivate', 'activate'].includes(task)) return { error: 'invalid' };
  if (id === admin.id) return { error: 'self' };

  const password = temporaryPassword();
  const staffId = await transaction(async (sql) => {
    const [user] =
      task === 'reset'
        ? await sql<{ staff_id: string }[]>`
            UPDATE users SET password_hash = crypt(${password}, gen_salt('bf', 12)),
                   must_change_password = true, reset_required = false, failed_attempts = 0
             WHERE id = ${id} AND role <> 'citizen' RETURNING staff_id`
        : await sql<{ staff_id: string }[]>`
            UPDATE users SET active = ${task === 'activate'}
             WHERE id = ${id} AND role <> 'citizen' RETURNING staff_id`;
    if (user && task !== 'activate') {
      await sql`UPDATE sessions SET revoked_at = now() WHERE user_id = ${id} AND revoked_at IS NULL`;
    }
    return user?.staff_id;
  });
  if (!staffId) return { error: 'invalid' };
  revalidatePath('/admin');
  return task === 'reset' ? { created: { staffId, password } } : {};
}
