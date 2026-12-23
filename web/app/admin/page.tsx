import Link from 'next/link';
import { requireRole, type Role } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { CreateStaffForm, StaffList } from './forms';

type User = {
  id: string;
  staff_id: string;
  name: string;
  role: Role;
  active: boolean;
  reset_required: boolean;
  department: string | null;
  department_name: string | null;
  wards: string[];
};

export default async function Admin() {
  const admin = await requireRole('administrator');
  const { t, name } = await getI18n();
  const sql = db();
  const [users, departments, wards] = await Promise.all([
    sql<User[]>`
      SELECT u.id, u.staff_id, u.name, u.role, u.active, u.reset_required, u.department, d.name AS department_name,
             ARRAY(SELECT ward::text FROM user_wards WHERE user_id = u.id ORDER BY ward) AS wards
        FROM users u LEFT JOIN departments d ON d.code = u.department
       WHERE u.role <> 'citizen'
       ORDER BY u.reset_required DESC, u.staff_id`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM departments WHERE NOT outside_agency ORDER BY code`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM wards ORDER BY code`,
  ]);
  const messages = {
    invalid: t('staffInvalid'),
    taken: t('staffTaken'),
    self: t('staffSelf'),
    tempPassword: t('tempPassword'),
  };
  const wardName = new Map(wards.map((w) => [w.code, name('wards', w.code, w.name)]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('administrator')}</h1>
        <Link href="/admin/audit" prefetch={false} className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 transition hover:bg-slate-50">
          {t('auditLog')}
        </Link>
      </div>
      <details className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="cursor-pointer px-4 py-4 font-semibold text-slate-900 sm:px-6">{t('addStaff')}</summary>
        <div className="border-t border-slate-200 px-4 py-4 sm:px-6">
          <CreateStaffForm
            labels={{
              staffId: t('staffId'),
              name: t('name'),
              role: t('role'),
              department: t('departmentForField'),
              wards: t('wardsForStaff'),
              submit: t('addStaff'),
            }}
            messages={messages}
            roles={(['field_officer', 'complaint_officer', 'ward_officer', 'administrator'] as const).map((r) => ({ value: r, label: t(r) }))}
            departments={departments.map((d) => ({ value: d.code, label: name('departments', d.code, d.name) }))}
            wards={wards.map((w) => ({ value: w.code, label: wardName.get(w.code)! }))}
          />
        </div>
      </details>
      <section className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">{t('staffAccounts')}</h2>
        <StaffList
          messages={messages}
          labels={{ reset: t('resetPassword'), deactivate: t('deactivate'), activate: t('activate') }}
          rows={users.map((u) => ({
            id: u.id,
            active: u.active,
            self: u.id === admin.id,
            heading: `${u.staff_id} · ${u.name}`,
            detail: [
              t(u.role),
              u.department && name('departments', u.department, u.department_name!),
              u.wards.map((w) => wardName.get(w)).join(', '),
              !u.active && t('deactivated'),
              u.reset_required && t('resetNeeded'),
            ]
              .filter(Boolean)
              .join(' · '),
          }))}
        />
      </section>
    </div>
  );
}
