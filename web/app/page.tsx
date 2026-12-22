import Link from 'next/link';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';

type Category = { code: string; name: string; checklist: string[] };
type Type = {
  code: string;
  category: string;
  name: string;
  deadline_hours: number;
  department: string;
  department_name: string;
  alternate: string | null;
  alternate_name: string | null;
};

export default async function Home() {
  const { t, name, checklistItem } = await getI18n();
  const sql = db();
  const [categories, types, [{ wards }]] = await Promise.all([
    sql<Category[]>`SELECT code, name, checklist FROM categories ORDER BY code`,
    sql<Type[]>`
      SELECT t.code, t.category, t.name, t.deadline_hours,
             d.code AS department, d.name AS department_name,
             a.code AS alternate, a.name AS alternate_name
        FROM complaint_types t
        JOIN departments d ON d.code = t.department
        LEFT JOIN departments a ON a.code = t.alternate_department
       ORDER BY t.code`,
    sql<{ wards: number }[]>`SELECT count(*)::int AS wards FROM wards`,
  ]);

  return (
    <>
      <Link href="/report" prefetch={false} className="mb-6 block rounded-md bg-slate-900 px-4 py-3 text-center text-white">
        {t('reportProblem')}
      </Link>
      <h1 className="text-2xl font-bold">{t('typesHeading')}</h1>
      <p className="mt-1 text-slate-600">
        {t('typesIntro', { types: types.length, categories: categories.length, wards })}
      </p>
      {categories.map((c) => (
        <details key={c.code} className="mt-3 rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer px-4 py-3 font-semibold">{name('categories', c.code, c.name)}</summary>
          <div className="border-t border-slate-200 px-4 py-3">
            <ul className="divide-y divide-slate-100">
              {types
                .filter((x) => x.category === c.code)
                .map((x) => (
                  <li key={x.code} className="py-2">
                    <p>{name('complaint_types', x.code, x.name)}</p>
                    <p className="text-sm text-slate-600">
                      {t('department')}: {name('departments', x.department, x.department_name)}
                      {x.alternate && ` ${t('or')} ${name('departments', x.alternate, x.alternate_name!)}`}
                      {' · '}
                      {t('deadline')}: {t('hours', { n: x.deadline_hours })}
                    </p>
                  </li>
                ))}
            </ul>
            <h2 className="mt-3 font-semibold">{t('checklistHeading')}</h2>
            <ul className="list-disc pl-5">
              {c.checklist.map((item) => (
                <li key={item}>{checklistItem(item)}</li>
              ))}
            </ul>
          </div>
        </details>
      ))}
    </>
  );
}
