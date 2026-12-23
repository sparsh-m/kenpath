// Shared priority helpers and officer priority override logic (AI15, D60, D61, D62).
import { record } from '@/lib/audit';
import type { Role } from '@/lib/auth/staff';
import { transaction } from '@/lib/db';

export const PRIORITY_LEVELS = ['low', 'medium', 'high'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];
export type PriorityFormState = { error?: 'caseInvalid'; saved?: boolean };

export type PrioritySummary = {
  urgency: number | null;
  urgency_model: string | null;
  priority_score: number;
  priority_override: PriorityLevel | null;
  priority_override_reason: string | null;
  repeat_count: number;
  duplicate_count: number;
};

type Translator = (key: never, values?: Record<string, string | number>) => string;

export function priorityLevel(
  score: number,
  urgency: number | null,
  override: PriorityLevel | null,
): PriorityLevel | null {
  if (override) return override;
  if (urgency === null) return null;
  if (score >= 0.65) return 'high';
  if (score >= 0.3) return 'medium';
  return 'low';
}

export function formatPriorityBadge(
  p: Pick<PrioritySummary, 'urgency' | 'urgency_model' | 'priority_score' | 'priority_override'>,
  t: Translator,
): { level: PriorityLevel | null; label: string } {
  const pct = Math.round(Math.min(1, Math.max(0, p.priority_score)) * 100);
  if (p.priority_override) {
    return {
      level: p.priority_override,
      label: `${t('priorityOverrideBadge' as never)}: ${t(p.priority_override as never)} (${pct}%)`,
    };
  }
  const level = priorityLevel(p.priority_score, p.urgency, null);
  if (level === null) {
    return {
      level: null,
      label: pct > 0 ? `${t('notRated' as never)} (${pct}%)` : t('notRated' as never),
    };
  }
  const demo = p.urgency_model === 'demo' ? ` (${t('demoValue' as never)})` : '';
  return {
    level,
    label: `${t('priorityLabel' as never)}: ${t(level as never)} (${pct}%)${demo}`,
  };
}

export type OverrideRole = 'complaint_officer' | 'field_officer' | 'ward_officer';

const ALLOWED_STATUSES: Record<OverrideRole, readonly string[]> = {
  complaint_officer: ['filed', 'returned', 'on_hold'],
  field_officer: ['assigned', 'approved'],
  ward_officer: ['inspected', 'flagged'],
};

type OverrideActor = {
  id: string;
  staffId: string;
  role: Role;
  wards: { code: string }[];
};

/** Sets or clears `priority_override` on an active case within the officer's role/ward scope (D62). */
export function overrideCasePriority(
  actor: OverrideActor,
  caseId: string,
  priorityRaw: string,
  reasonRaw: string,
  address: string,
): Promise<boolean> {
  if (actor.role === 'administrator') return Promise.resolve(false);
  const allowedStatuses = ALLOWED_STATUSES[actor.role];
  if (!/^\d+$/.test(caseId)) return Promise.resolve(false);
  const nextPriority = priorityRaw === '' ? null : (PRIORITY_LEVELS.find((p) => p === priorityRaw) ?? undefined);
  if (nextPriority === undefined) return Promise.resolve(false);
  const reason = nextPriority ? reasonRaw.trim().slice(0, 500) || null : null;

  return transaction(async (sql) => {
    const [c] = await sql<{
      tracking_number: string;
      status: string;
      officer_id: string | null;
      priority_override: PriorityLevel | null;
      priority_override_reason: string | null;
    }[]>`
      SELECT tracking_number, status::text AS status, officer_id,
             priority_override::text AS priority_override, priority_override_reason
        FROM complaints
       WHERE id = ${caseId} AND ward = ANY(${actor.wards.map((w) => w.code)}::ward_code[])
       FOR UPDATE`;

    if (!c || !allowedStatuses.includes(c.status)) return false;
    if (actor.role === 'field_officer' && c.officer_id !== actor.id) return false;
    if (c.priority_override === nextPriority && (c.priority_override_reason ?? null) === reason) {
      return true;
    }

    await sql`
      UPDATE complaints
         SET priority_override = ${nextPriority}::severity,
             priority_override_reason = ${reason},
             priority_override_by = ${nextPriority ? actor.id : null},
             priority_override_at = ${nextPriority ? sql`now()` : null}
       WHERE id = ${caseId}`;

    await record(sql, {
      actor,
      action: 'priority_overridden',
      target: c.tracking_number,
      old: {
        priority: c.priority_override,
        ...(c.priority_override_reason && { reason: c.priority_override_reason }),
      },
      new: {
        priority: nextPriority,
        ...(reason && { reason }),
      },
      address,
    });
    return true;
  });
}
