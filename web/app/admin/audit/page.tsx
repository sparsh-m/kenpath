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
    <>
      <Link href="/admin" prefetch={false} className="underline">
        {t('back')}
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{t('auditLog')}</h1>
      {broken === null ? (
        <p role="status" className="mt-2 rounded-md border border-green-300 bg-green-50 px-3 py-2">
          {t('chainIntact')}
        </p>
      ) : (
        <p role="alert" className={`mt-2 ${errorBox}`}>
          {t('chainBroken', { n: broken })}
        </p>
      )}
      {latest && (
        <p className="mt-2 text-sm text-slate-600">
          {t('latestChecksum', { n: latest.id })} <code className="break-all">{latest.checksum}</code>
        </p>
      )}
      <ol className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {entries.map((e) => (
          <li key={e.id} className="px-4 py-2">
            <p>
              <span className="text-slate-500">#{e.id}</span> <strong>{t(e.action)}</strong>
              {e.target && ` · ${e.target}`}
            </p>
            <p className="text-sm text-slate-600">
              {time.format(e.at)} · {actorLabel(e.actor)}
              {e.address && ` · ${e.address}`}
            </p>
            {Boolean(e.old_value || e.new_value) && (
              <p className="text-sm break-all text-slate-600">
                {Boolean(e.old_value) && `${JSON.stringify(e.old_value)} → `}
                {JSON.stringify(e.new_value)}
              </p>
            )}
            <p className="text-xs break-all text-slate-400">{e.checksum}</p>
          </li>
        ))}
      </ol>
      {oldest && Number(oldest) > 1 && (
        <Link href={`/admin/audit?before=${oldest}`} prefetch={false} className="mt-3 inline-block underline">
          {t('olderEntries')}
        </Link>
      )}
    </>
  );
}
