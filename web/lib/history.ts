// Per-case history (X5) read through the restricted `case_history` view.
import type { AuditAction } from '@/lib/audit';
import { db } from '@/lib/db';

export type CaseHistoryRow = {
  id: string;
  at: Date;
  actor: string;
  action: AuditAction;
  target: string;
  old_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
};

export type HistoryItem = {
  id: string;
  at: string;
  actor: string;
  actionLabel: string;
  details: string[];
};

export async function getCaseHistoryRows(trackingNumbers: string[]) {
  if (trackingNumbers.length === 0) return {} as Record<string, CaseHistoryRow[]>;
  const rows = await db()<CaseHistoryRow[]>`
    SELECT id, at, actor, action, target, old_value, new_value
      FROM case_history
     WHERE target = ANY(${trackingNumbers})
     ORDER BY id ASC`;
  const byTarget: Record<string, CaseHistoryRow[]> = {};
  for (const row of rows) (byTarget[row.target] ??= []).push(row);
  return byTarget;
}

type FormatCtx = {
  t: (key: never, values?: Record<string, string | number>) => string;
  typeName: (code: string) => string;
  departmentName: (code: string) => string;
  formatTime: (date: Date) => string;
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Formats raw `case_history` rows for display, highlighting whether AI suggestions were kept or changed (X5). */
export function formatCaseHistory(rows: CaseHistoryRow[], ctx: FormatCtx): HistoryItem[] {
  let suggestedType: string | null = null;
  let suggestedSeverity: string | null = null;
  let suggestedDeadlineUrgent: boolean | null = null;

  return rows.map((r) => {
    const n = r.new_value ?? {};
    const o = r.old_value ?? {};
    const details: string[] = [];

    if (r.action === 'type_suggested') {
      suggestedType = str(n.type);
      suggestedSeverity = str(n.severity);
      suggestedDeadlineUrgent = typeof n.deadline_urgent === 'boolean' ? n.deadline_urgent : null;
      if (suggestedType) details.push(`${ctx.t('type' as never)}: ${ctx.typeName(suggestedType)}`);
      if (suggestedSeverity) details.push(`${ctx.t('severity' as never)}: ${ctx.t(suggestedSeverity as never)}`);
      if (suggestedDeadlineUrgent !== null) {
        details.push(
          `${ctx.t('deadline' as never)}: ${ctx.t((suggestedDeadlineUrgent ? 'urgentDeadline' : 'normalDeadline') as never)}`,
        );
      }
    } else if (r.action === 'case_assigned') {
      const assignedType = str(n.type);
      const assignedDept = str(n.department);
      const assignedSev = str(n.severity);
      const assignedOfficer = str(n.officer);
      const suggestedUrgent =
        typeof n.suggested_deadline_urgent === 'boolean' ? n.suggested_deadline_urgent : suggestedDeadlineUrgent;
      const assignedUrgent = n.deadline_urgent === true;
      if (assignedType) {
        const aiNote =
          suggestedType === null
            ? ''
            : assignedType === suggestedType
              ? ` (${ctx.t('aiKept' as never)})`
              : ` (${ctx.t('aiChanged' as never, { from: ctx.typeName(suggestedType) })})`;
        details.push(`${ctx.t('type' as never)}: ${ctx.typeName(assignedType)}${aiNote}`);
      }
      if (assignedDept) details.push(`${ctx.t('department' as never)}: ${ctx.departmentName(assignedDept)}`);
      if (assignedSev) {
        const sevNote =
          suggestedSeverity === null
            ? ''
            : assignedSev === suggestedSeverity
              ? ` (${ctx.t('aiKept' as never)})`
              : ` (${ctx.t('aiChanged' as never, { from: ctx.t(suggestedSeverity as never) })})`;
        details.push(`${ctx.t('severity' as never)}: ${ctx.t(assignedSev as never)}${sevNote}`);
      }
      if (assignedOfficer) details.push(`${ctx.t('fieldOfficer' as never)}: ${assignedOfficer}`);
      if (typeof n.deadline_hours === 'number') {
        const modeLabel = assignedUrgent ? ctx.t('urgentDeadline' as never) : ctx.t('normalDeadline' as never);
        const dlAiNote =
          suggestedUrgent === null
            ? ''
            : assignedUrgent === suggestedUrgent
              ? ` · ${ctx.t('aiKept' as never)}`
              : ` · ${ctx.t('aiChanged' as never, { from: ctx.t((suggestedUrgent ? 'urgentDeadline' : 'normalDeadline') as never) })}`;
        details.push(`${ctx.t('deadline' as never)}: ${ctx.t('hours' as never, { n: n.deadline_hours })} (${modeLabel}${dlAiNote})`);
      }
    } else if (r.action === 'inspection_submitted') {
      const oldSev = str(o.severity);
      const newSev = str(n.severity);
      if (newSev) {
        const sevText =
          oldSev && oldSev !== newSev
            ? `${ctx.t(oldSev as never)} → ${ctx.t(newSev as never)}`
            : ctx.t(newSev as never);
        details.push(`${ctx.t('severity' as never)}: ${sevText}`);
      }
      if (typeof n.estimated_cost === 'number') {
        details.push(`${ctx.t('estimatedCost' as never)}: ₹${n.estimated_cost}`);
      }
      if (typeof n.checklist_done === 'number' && typeof n.checklist_total === 'number') {
        details.push(`${ctx.t('checklist' as never)}: ${n.checklist_done}/${n.checklist_total}`);
      }
      if (typeof n.photos === 'number') {
        details.push(`${ctx.t('inspectionPhotos' as never)}: ${n.photos}`);
      }
      if (n.ai_draft_edited === true) {
        details.push(ctx.t('aiDraftEdited' as never));
      } else if (n.ai_draft_edited === false) {
        details.push(ctx.t('aiDraftKept' as never));
      }
    } else if (r.action === 'case_returned') {
      const reason = str(n.reason);
      if (reason) details.push(`${ctx.t('returnReason' as never)}: ${reason}`);
    } else if (r.action === 'case_held') {
      const reason = str(n.reason);
      if (reason) details.push(`${ctx.t('holdReason' as never)}: ${reason}`);
    } else if (r.action === 'case_flagged') {
      const reason = str(n.reason);
      const note = str(n.note);
      const aiNote = n.ai_flagged === true ? ` (${ctx.t('aiFlagAgreed' as never)})` : '';
      if (reason) details.push(`${ctx.t(reason as never)}${aiNote}${note ? ` · ${note}` : ''}`);
    } else if (r.action === 'emergency_referred') {
      const service = str(n.service);
      const note = str(n.note);
      const aiNote = n.ai_flagged === true ? ` (${ctx.t('aiFlagAgreed' as never)})` : '';
      if (service) {
        const svcLabel = ['1916', '112', '101', '100', '108'].includes(service)
          ? ctx.t(`emergency_${service}` as never)
          : service;
        details.push(`${ctx.t('emergencyService' as never)}: ${svcLabel}${aiNote}`);
      }
      if (note) details.push(note);
    } else if (r.action === 'case_approved' || r.action === 'case_rejected') {
      const reason = str(n.reason);
      const order = str(n.order);
      if (reason) details.push(`${ctx.t('decisionReason' as never)}: ${reason}`);
      if (order) details.push(`${ctx.t('orderText' as never)}: ${order}`);
      if (n.ai_order_edited === true) {
        details.push(ctx.t('aiOrderEdited' as never));
      } else if (n.ai_order_edited === false) {
        details.push(ctx.t('aiOrderKept' as never));
      }
    } else if (r.action === 'ward_returned') {
      const officer = str(n.officer);
      const reason = str(n.reason);
      if (officer) details.push(`${ctx.t('fieldOfficer' as never)}: ${officer}`);
      if (reason) details.push(`${ctx.t('returnReason' as never)}: ${reason}`);
    } else if (r.action === 'flag_closed') {
      const flagReason = str(n.flag_reason);
      const duplicateOf = str(n.duplicate_of);
      const reason = str(n.reason);
      const order = str(n.order);
      if (flagReason) details.push(ctx.t(flagReason as never));
      if (duplicateOf) details.push(`${ctx.t('duplicateOf' as never)}: ${duplicateOf}`);
      if (reason) details.push(`${ctx.t('decisionReason' as never)}: ${reason}`);
      if (order) details.push(`${ctx.t('orderText' as never)}: ${order}`);
    } else if (r.action === 'flag_returned') {
      const reason = str(n.reason);
      if (reason) details.push(`${ctx.t('returnReason' as never)}: ${reason}`);
    } else if (r.action === 'case_closed') {
      if (typeof n.photos === 'number') {
        details.push(`${ctx.t('completionPhotosCount' as never)}: ${n.photos}`);
      }
      if (str(n.completion_proof) === 'night_photo') {
        details.push(ctx.t('nightPhotoProof' as never));
      }
      const aiImp = str(n.ai_improvement);
      if (aiImp && ['improved', 'not_improved', 'cannot_tell'].includes(aiImp)) {
        details.push(`${ctx.t('aiImprovementLabel' as never)}: ${ctx.t(`aiVerdict_${aiImp}` as never)}`);
      }
      const note = str(n.note);
      if (note) details.push(`${ctx.t('completionNote' as never)}: ${note}`);
    } else if (r.action === 'completion_flagged') {
      if (typeof n.photos === 'number') {
        details.push(`${ctx.t('completionPhotosCount' as never)}: ${n.photos}`);
      }
      const aiImp = str(n.ai_improvement);
      if (aiImp && ['improved', 'not_improved', 'cannot_tell'].includes(aiImp)) {
        details.push(`${ctx.t('aiImprovementLabel' as never)}: ${ctx.t(`aiVerdict_${aiImp}` as never)}`);
      }
      if (Array.isArray(n.flags) && n.flags.length > 0) {
        const flagLabels = n.flags
          .filter((f): f is string => typeof f === 'string' && f.length > 0)
          .map((f) => ctx.t(`photoFlag_${f}` as never));
        if (flagLabels.length > 0) details.push(flagLabels.join(', '));
      }
      const note = str(n.note);
      if (note) details.push(`${ctx.t('completionNote' as never)}: ${note}`);
    } else if (r.action === 'completion_accepted') {
      const aiImp = str(n.ai_improvement);
      if (aiImp && ['improved', 'not_improved', 'cannot_tell'].includes(aiImp)) {
        details.push(`${ctx.t('aiImprovementLabel' as never)}: ${ctx.t(`aiVerdict_${aiImp}` as never)}`);
      }
      const reason = str(n.reason);
      if (reason) details.push(`${ctx.t('decisionReason' as never)}: ${reason}`);
    } else if (r.action === 'completion_returned') {
      const officer = str(n.officer);
      const reason = str(n.reason);
      if (officer) details.push(`${ctx.t('fieldOfficer' as never)}: ${officer}`);
      if (reason) details.push(`${ctx.t('returnReason' as never)}: ${reason}`);
    } else if (r.action === 'case_overdue') {
      const deadlineRaw = str(n.deadline_at);
      if (deadlineRaw) {
        const d = new Date(deadlineRaw);
        if (!Number.isNaN(d.getTime())) details.push(`${ctx.t('deadlineMissedAt' as never)}: ${ctx.formatTime(d)}`);
      }
      const statusAtBreach = str(n.status);
      if (statusAtBreach) details.push(ctx.t(`status_${statusAtBreach}` as never));
    } else if (r.action === 'priority_overridden') {
      const oldP = str(o.priority);
      const newP = str(n.priority);
      const reason = str(n.reason);
      const fromText = oldP ? ctx.t(oldP as never) : ctx.t('priorityCalculated' as never);
      const toText = newP ? ctx.t(newP as never) : ctx.t('priorityCalculated' as never);
      details.push(`${ctx.t('priorityLabel' as never)}: ${fromText} → ${toText}`);
      if (reason) details.push(`${ctx.t('decisionReason' as never)}: ${reason}`);
    } else if (r.action === 'rule_accepted' || r.action === 'rule_removed' || r.action === 'rule_attached') {
      const ruleKey = str(n.rule_key);
      const section = str(n.section);
      if (ruleKey) details.push(section ? `${ruleKey} (§ ${section})` : ruleKey);
      if (n.was_ai_suggested === true) details.push(ctx.t('ruleAiSuggestedTag' as never));
    }

    const actorLabel =
      r.actor === 'server'
        ? ctx.t('actor_server' as never)
        : r.actor === 'citizen'
          ? ctx.t('actor_citizen' as never)
          : r.actor === 'unknown'
            ? ctx.t('actor_unknown' as never)
            : r.actor;

    return {
      id: r.id,
      at: ctx.formatTime(r.at),
      actor: actorLabel,
      actionLabel: ctx.t(r.action as never),
      details,
    };
  });
}
