-- migrate:up
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'assigned';
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'returned';   -- sent back by the Field Officer
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'on_hold';
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'flagged';    -- waiting for the Ward Officer
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'complaint_registered';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_assigned';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_held';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_resumed';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_flagged';

CREATE TYPE severity AS ENUM ('low','medium','high');
CREATE TYPE complaint_source AS ENUM ('online','walk_in','phone');
CREATE TYPE flag_reason AS ENUM ('spam','duplicate','other_agency','other');

ALTER TABLE complaints
  ALTER COLUMN citizen_id DROP NOT NULL,
  ADD COLUMN source complaint_source NOT NULL DEFAULT 'online',
  ADD COLUMN registered_by bigint REFERENCES users,
  ADD COLUMN caller_name text CHECK (length(caller_name) <= 100),
  ADD COLUMN caller_phone text CHECK (caller_phone ~ '^\+91[6-9][0-9]{9}$'),
  -- From the decision model. urgency runs from 0 to 1 and only orders the queue.
  ADD COLUMN urgency real CHECK (urgency BETWEEN 0 AND 1),
  ADD COLUMN urgency_model text,
  ADD COLUMN suggested_severity severity,
  -- Decided by the Complaint Officer.
  ADD COLUMN severity severity,
  ADD COLUMN officer_id bigint REFERENCES users,
  ADD COLUMN assigned_at timestamptz,
  ADD COLUMN hold_reason text CHECK (length(hold_reason) <= 500),
  ADD COLUMN flag_reason flag_reason,
  ADD COLUMN flag_note text CHECK (length(flag_note) <= 500),
  ADD CONSTRAINT online_has_citizen CHECK (source <> 'online' OR citizen_id IS NOT NULL);
CREATE INDEX ON complaints (officer_id, status);

-- migrate:down
ALTER TABLE complaints
  DROP CONSTRAINT online_has_citizen,
  DROP COLUMN source, DROP COLUMN registered_by, DROP COLUMN caller_name, DROP COLUMN caller_phone,
  DROP COLUMN urgency, DROP COLUMN urgency_model, DROP COLUMN suggested_severity, DROP COLUMN severity,
  DROP COLUMN officer_id, DROP COLUMN assigned_at, DROP COLUMN hold_reason, DROP COLUMN flag_reason,
  DROP COLUMN flag_note;
DROP TYPE flag_reason, complaint_source, severity;
-- PostgreSQL cannot remove the added enum values.
