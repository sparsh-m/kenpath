import type postgres from 'postgres';

export type AuditAction =
  | 'signed_in' | 'signed_out' | 'wrong_password' | 'sign_in_refused' | 'account_blocked' | 'token_reused'
  | 'password_changed' | 'password_reset' | 'account_created' | 'account_activated' | 'account_deactivated'
  | 'complaint_filed' | 'type_suggested'
  | 'complaint_registered' | 'case_assigned' | 'case_held' | 'case_resumed' | 'case_flagged'
  | 'inspection_submitted' | 'case_returned'
  | 'case_approved' | 'ward_returned' | 'case_rejected' | 'flag_closed' | 'flag_returned'
  | 'case_closed'
  | 'completion_flagged' | 'completion_accepted' | 'completion_returned'
  | 'case_overdue'
  | 'emergency_referred'
  | 'priority_overridden'
  | 'rule_accepted'
  | 'rule_removed'
  | 'rule_attached'
  | 'ward_question_asked';

export type AuditEntry = {
  actor: { id: string | null; staffId: string } | 'server' | null;
  action: AuditAction;
  target?: string;
  old?: postgres.JSONValue;
  new?: postgres.JSONValue;
  address?: string;
};

/**
 * Adds one entry. Call it on the same transaction as the change it describes, so neither is
 * saved without the other, and call it last: writers to the log wait for one another.
 */
export async function record(sql: postgres.Sql, e: AuditEntry) {
  const actorId = e.actor === 'server' ? null : (e.actor?.id ?? null);
  const actorName = e.actor === 'server' ? 'server' : (e.actor?.staffId ?? 'unknown');
  await sql`
    INSERT INTO audit_log (actor_id, actor, action, target, old_value, new_value, address)
    VALUES (${actorId}, ${actorName}, ${e.action}, ${e.target ?? null},
            ${e.old === undefined ? null : sql.json(e.old)}, ${e.new === undefined ? null : sql.json(e.new)},
            ${e.address ?? null})`;
}
