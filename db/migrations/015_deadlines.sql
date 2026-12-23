-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_overdue';

ALTER TABLE complaints
  ADD COLUMN overdue_at timestamptz,
  ADD COLUMN deadline_hours integer CHECK (deadline_hours > 0),
  ADD COLUMN deadline_urgent boolean NOT NULL DEFAULT false,
  ADD COLUMN suggested_deadline_urgent boolean;

-- Speeds up the scheduled sweeper scanning active cases with a deadline.
CREATE INDEX complaints_overdue_sweep_idx
  ON complaints (deadline_at)
  WHERE overdue_at IS NULL AND deadline_at IS NOT NULL AND status NOT IN ('rejected', 'closed');

-- Reusable remaining-time calculation in seconds for AI15 (prio), queue sorting, and UI indicators.
-- Returns NULL before a deadline is set or once the clock stops on rejected/closed cases.
CREATE FUNCTION case_time_left_seconds(s complaint_status, deadline timestamptz)
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN deadline IS NULL OR s IN ('rejected', 'closed') THEN NULL
    ELSE round(extract(epoch FROM deadline - now()))::integer
  END
$$;

GRANT EXECUTE ON FUNCTION case_time_left_seconds(complaint_status, timestamptz) TO wardpravah_app;

-- migrate:down
REVOKE EXECUTE ON FUNCTION case_time_left_seconds(complaint_status, timestamptz) FROM wardpravah_app;
DROP FUNCTION case_time_left_seconds(complaint_status, timestamptz);
DROP INDEX complaints_overdue_sweep_idx;
ALTER TABLE complaints
  DROP COLUMN suggested_deadline_urgent,
  DROP COLUMN deadline_urgent,
  DROP COLUMN deadline_hours,
  DROP COLUMN overdue_at;
-- PostgreSQL cannot remove the added audit_action value.
