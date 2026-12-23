import Link from 'next/link';
import type { AuditAction } from '@/lib/audit';
import { requireRole } from '@/lib/auth/staff';
import { auditorDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { errorBox } from '../../ui';

const PAGE = 100;

type Entry = {
  id: string;
  at: Date;
  actor: string;
  action: AuditAction;
  target: string | null;
  old_value: unknown;
  new_value: unknown;
  address: string | null;
  checksum: string;
};

export default async function Audit({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  await requireRole('administrator');
  const { t, lang } = await getI18n();
  const { before } = await searchParams;
  const sql = auditorDb();
  const [entries, [{ broken }], [latest]] = await Promise.all([
    sql<Entry[]>`
      SELECT id, at, actor, action, target, old_value, new_value, address, encode(checksum, 'hex') AS checksum
        FROM audit_log
       ${before && /^\d{1,15}$/.test(before) ? sql`WHERE id < ${before}` : sql``}
       ORDER BY id DESC LIMIT ${PAGE}`,
    sql<{ broken: string | null }[]>`SELECT audit_first_broken() AS broken`,
    sql<{ id: string; checksum: string }[]>`SELECT id, encode(checksum, 'hex') AS checksum FROM audit_log ORDER BY id DESC LIMIT 1`,
  ]);
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  });
  const actorLabel = (actor: string) =>
    actor === 'server'
      ? t('actor_server')
      : actor === 'citizen'
        ? t('actor_citizen')
        : actor === 'unknown'
          ? t('actor_unknown')
          : actor;
  const oldest = entries.at(-1)?.id;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <Link href="/admin" prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900">
          {t('back')}
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('auditLog')}</h1>
      </div>
      <div className="space-y-2">
        {broken === null ? (
          <p role="status" className="rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-950">
            {t('chainIntact')}
          </p>
        ) : (
          <p role="alert" className={errorBox}>
            {t('chainBroken', { n: broken })}
          </p>
        )}
        {latest && (
          <p className="text-xs text-slate-600">
            {t('latestChecksum', { n: latest.id })} <code className="break-all font-mono text-slate-700">{latest.checksum}</code>
          </p>
        )}
      </div>
      <ol className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white shadow-sm">
        {entries.map((e) => (
          <li key={e.id} className="space-y-1 px-4 py-4 sm:px-6">
            <p className="text-sm">
              <span className="tabular-nums text-slate-600">#{e.id}</span> <strong className="font-semibold text-slate-900">{t(e.action)}</strong>
              {e.target && <span className="text-slate-700"> · {e.target}</span>}
            </p>
            <p className="text-xs text-slate-600">
              {time.format(e.at)} · {actorLabel(e.actor)}
              {e.address && ` · ${e.address}`}
            </p>
            {Boolean(e.old_value || e.new_value) && (
              <p className="break-all text-xs text-slate-700">
                {Boolean(e.old_value) && `${JSON.stringify(e.old_value)} → `}
                {JSON.stringify(e.new_value)}
              </p>
            )}
            <p className="break-all font-mono text-xs text-slate-600">{e.checksum}</p>
          </li>
        ))}
      </ol>
      {oldest && Number(oldest) > 1 && (
        <Link href={`/admin/audit?before=${oldest}`} prefetch={false} className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 transition hover:bg-slate-50">
          {t('olderEntries')}
        </Link>
      )}
    </div>
  );
}
