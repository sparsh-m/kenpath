import { requireRole, type Role } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';

export async function RoleHome({ role }: { role: Role }) {
  const staff = await requireRole(role);
  const { t, name } = await getI18n();
  return (
    <>
      <h1 className="text-2xl font-bold">{t(role)}</h1>
      <p className="mt-2">
        {t('yourWards')}: {staff.wards.map((w) => name('wards', w.code, w.name)).join(', ')}
      </p>
      <p className="mt-2 text-slate-600">{t('noCases')}</p>
    </>
  );
}
