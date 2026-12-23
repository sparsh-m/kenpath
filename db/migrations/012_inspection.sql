-- migrate:up
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'inspected';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'inspection_submitted';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_returned';
CREATE TYPE photo_kind AS ENUM ('complaint', 'inspection', 'completion');

ALTER TABLE complaints
  ADD COLUMN return_reason text CHECK (length(return_reason) <= 500);

CREATE TABLE inspections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  officer_id bigint NOT NULL REFERENCES users,
  checklist_results jsonb NOT NULL DEFAULT '[]',
  remarks text CHECK (length(remarks) <= 2000),
  severity severity NOT NULL,
  estimated_cost numeric(12, 2) CHECK (estimated_cost >= 0),
  supplier_ref text CHECK (length(supplier_ref) <= 100),
  -- Hooks for AI5 (missing checklist/evidence gaps) and AI6 (Marathi draft report).
  ai_gaps jsonb,
  ai_draft text,
  ai_model text,
  report text CHECK (length(report) <= 4000),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX inspections_one_draft ON inspections (complaint_id, officer_id) WHERE submitted_at IS NULL;
CREATE INDEX inspections_complaint_submitted ON inspections (complaint_id, submitted_at);

ALTER TABLE complaint_photos
  ADD COLUMN kind photo_kind NOT NULL DEFAULT 'complaint',
  ADD COLUMN inspection_id bigint REFERENCES inspections ON DELETE CASCADE,
  ADD COLUMN uploaded_by bigint REFERENCES users,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX complaint_photos_kind_idx ON complaint_photos (complaint_id, kind, created_at);

-- Only unsubmitted draft inspection photos may be deleted; citizen, submitted, and completion photos are permanent.
CREATE FUNCTION complaint_photo_allow_delete() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE is_open boolean;
BEGIN
  IF OLD.kind <> 'inspection' OR OLD.inspection_id IS NULL THEN
    RAISE EXCEPTION 'only unsubmitted inspection photos can be deleted; this photo cannot be changed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT (submitted_at IS NULL) INTO is_open FROM inspections WHERE id = OLD.inspection_id;
  IF NOT COALESCE(is_open, false) THEN
    RAISE EXCEPTION 'submitted inspection photos cannot be changed or deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER complaint_photo_delete_guard
  BEFORE DELETE ON complaint_photos FOR EACH ROW EXECUTE FUNCTION complaint_photo_allow_delete();

CREATE INDEX audit_log_target_id_idx ON audit_log (target, id) WHERE target IS NOT NULL;

-- Per-case history (X5) over audit_log, hiding auth/staff events, IPs, actor_id, db_user, and checksums.
CREATE VIEW case_history AS
SELECT id, at, actor, action, target, old_value, new_value
  FROM audit_log
 WHERE target ~ '^WP-[0-9]{4}-[0-9]+$'
   AND action NOT IN (
     'signed_in','signed_out','wrong_password','sign_in_refused','account_blocked','token_reused',
     'password_changed','password_reset','account_created','account_activated','account_deactivated'
   );

GRANT SELECT, INSERT, UPDATE ON inspections TO wardpravah_app;
GRANT DELETE ON complaint_photos TO wardpravah_app;
GRANT SELECT ON case_history TO wardpravah_app;

-- migrate:down
REVOKE SELECT ON case_history FROM wardpravah_app;
REVOKE DELETE ON complaint_photos FROM wardpravah_app;
REVOKE SELECT, INSERT, UPDATE ON inspections FROM wardpravah_app;
DROP VIEW case_history;
DROP INDEX audit_log_target_id_idx;
DROP TRIGGER complaint_photo_delete_guard ON complaint_photos;
DROP FUNCTION complaint_photo_allow_delete();
DROP INDEX complaint_photos_kind_idx;
ALTER TABLE complaint_photos
  DROP COLUMN created_at,
  DROP COLUMN uploaded_by,
  DROP COLUMN inspection_id,
  DROP COLUMN kind;
DROP TABLE inspections;
ALTER TABLE complaints DROP COLUMN return_reason;
DROP TYPE photo_kind;
-- PostgreSQL cannot remove the added enum values.
