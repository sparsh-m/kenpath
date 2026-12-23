// Deadline tracking, background overdue sweeper (T3, D48), and time-left formatting (X4).
import { record } from '@/lib/audit';
import { transaction } from '@/lib/db';

const SWEEP_BATCH = 100;
const MAX_BATCHES_PER_RUN = 10;

/**
 * Marks active cases whose deadline has passed with `overdue_at` and logs `'case_overdue'`
 * in `audit_log` under `actor = 'server'`. Uses a transaction-scoped advisory lock so
 * multiple workers never double-mark the same breach.
 */
export async function sweepOverdueCases(): Promise<number> {
  let totalMarked = 0;

  for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
    const marked = await transaction(async (sql) => {
      const [{ locked }] = await sql<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext('sweep_overdue_cases')) AS locked`;
      if (!locked) return -1;

      const rows = await sql<{ id: string; tracking_number: string; status: string; deadline_at: Date }[]>`
        SELECT id, tracking_number, status::text AS status, deadline_at
          FROM complaints
         WHERE status NOT IN ('rejected', 'closed')
           AND deadline_at IS NOT NULL
           AND deadline_at <= now()
           AND overdue_at IS NULL
         ORDER BY deadline_at ASC, id ASC
         LIMIT ${SWEEP_BATCH}
         FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return 0;

      const ids = rows.map((r) => r.id);
      await sql`UPDATE complaints SET overdue_at = now() WHERE id = ANY(${ids}::bigint[])`;

      for (const r of rows) {
        await record(sql, {
          actor: 'server',
          action: 'case_overdue',
          target: r.tracking_number,
          old: { overdue: false },
          new: { status: r.status, deadline_at: r.deadline_at.toISOString() },
        });
      }
      return rows.length;
    });

    if (marked <= 0) break;
    totalMarked += marked;
    if (marked < SWEEP_BATCH) break;
  }

  return totalMarked;
}

type Translator = (key: never, values?: Record<string, string | number>) => string;

/** Formats remaining time or overdue duration; returns null when no active clock is running. */
export function formatTimeLeft(seconds: number | null, overdue: boolean, t: Translator): string | null {
  if (seconds === null) return null;

  if (overdue || seconds <= 0) {
    const elapsed = Math.max(0, -seconds);
    if (elapsed >= 86400) {
      const d = Math.floor(elapsed / 86400);
      const h = Math.floor((elapsed % 86400) / 3600);
      return h > 0 ? t('overdueByDaysHours' as never, { d, h }) : t('overdueByDays' as never, { d });
    }
    if (elapsed >= 3600) {
      return t('overdueByHours' as never, { h: Math.floor(elapsed / 3600) });
    }
    return t('overdueByMinutes' as never, { m: Math.max(1, Math.floor(elapsed / 60)) });
  }

  if (seconds >= 86400) {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    return h > 0 ? t('dueInDaysHours' as never, { d, h }) : t('dueInDays' as never, { d });
  }
  if (seconds >= 3600) {
    return t('dueInHours' as never, { h: Math.floor(seconds / 3600) });
  }
  return t('dueInMinutes' as never, { m: Math.max(1, Math.ceil(seconds / 60)) });
}
