-- migrate:up
-- Pass 2: Cached spot-repeat/duplicate counts, indexable RLS, hot indexes, batch overdue audit helper, and CHECK constraints (D93, D96).

-- 1. Trigger-maintained repeat_count and duplicate_count on complaints (D93).
ALTER TABLE complaints
  ADD COLUMN repeat_count integer NOT NULL DEFAULT 0 CHECK (repeat_count >= 0),
  ADD COLUMN duplicate_count integer NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0);

UPDATE complaints c
   SET repeat_count = case_spot_repeat_count(c.id, c.ward, c.location, c.created_at),
       duplicate_count = case_duplicate_count(c.id);

GRANT SELECT (repeat_count, duplicate_count) ON complaints TO wardpravah_qa;

CREATE FUNCTION sync_complaint_repeat_counts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  old_active boolean;
  new_active boolean;
  geom_same boolean;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    WITH targets AS MATERIALIZED (
      SELECT c2.id
        FROM complaints c2
       WHERE c2.id = NEW.id
          OR (
            NEW.status <> 'rejected'
            AND c2.id <> NEW.id
            AND c2.ward = NEW.ward
            AND c2.created_at >= NEW.created_at - interval '90 days'
            AND c2.created_at <= NEW.created_at + interval '90 days'
            AND ST_DWithin(c2.location::geography, NEW.location::geography, 50)
          )
       ORDER BY c2.id ASC
       FOR NO KEY UPDATE
    )
    UPDATE complaints c2
       SET repeat_count = case_spot_repeat_count(c2.id, c2.ward, c2.location, c2.created_at)
      FROM targets
     WHERE c2.id = targets.id;
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'rejected' THEN
      WITH targets AS MATERIALIZED (
        SELECT c2.id
          FROM complaints c2
         WHERE c2.ward = OLD.ward
           AND c2.created_at >= OLD.created_at - interval '90 days'
           AND c2.created_at <= OLD.created_at + interval '90 days'
           AND ST_DWithin(c2.location::geography, OLD.location::geography, 50)
         ORDER BY c2.id ASC
         FOR NO KEY UPDATE
      )
      UPDATE complaints c2
         SET repeat_count = case_spot_repeat_count(c2.id, c2.ward, c2.location, c2.created_at)
        FROM targets
       WHERE c2.id = targets.id;
    END IF;
    RETURN NULL;
  END IF;

  -- TG_OP = 'UPDATE'
  old_active := (OLD.status <> 'rejected');
  new_active := (NEW.status <> 'rejected');
  geom_same := ST_Equals(OLD.location, NEW.location);

  IF OLD.ward = NEW.ward
     AND geom_same
     AND OLD.created_at = NEW.created_at
     AND old_active = new_active THEN
    RETURN NULL;
  END IF;

  WITH targets AS MATERIALIZED (
    SELECT c2.id
      FROM complaints c2
     WHERE c2.id = NEW.id
        OR (
          old_active
          AND c2.id <> NEW.id
          AND c2.ward = OLD.ward
          AND c2.created_at >= OLD.created_at - interval '90 days'
          AND c2.created_at <= OLD.created_at + interval '90 days'
          AND ST_DWithin(c2.location::geography, OLD.location::geography, 50)
        )
        OR (
          new_active
          AND c2.id <> NEW.id
          AND c2.ward = NEW.ward
          AND c2.created_at >= NEW.created_at - interval '90 days'
          AND c2.created_at <= NEW.created_at + interval '90 days'
          AND ST_DWithin(c2.location::geography, NEW.location::geography, 50)
        )
     ORDER BY c2.id ASC
     FOR NO KEY UPDATE
  )
  UPDATE complaints c2
     SET repeat_count = case_spot_repeat_count(c2.id, c2.ward, c2.location, c2.created_at)
    FROM targets
   WHERE c2.id = targets.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER complaints_repeat_count_sync
  AFTER INSERT OR DELETE OR UPDATE OF status, ward, location, created_at ON complaints
  FOR EACH ROW EXECUTE FUNCTION sync_complaint_repeat_counts();

CREATE FUNCTION sync_complaint_dup_counts_ins()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  WITH ids AS (
    SELECT complaint_id AS id FROM new_rows
    UNION
    SELECT candidate_id AS id FROM new_rows
  ),
  targets AS MATERIALIZED (
    SELECT c.id FROM complaints c
     JOIN ids ON ids.id = c.id
     ORDER BY c.id ASC
     FOR NO KEY UPDATE
  )
  UPDATE complaints c
     SET duplicate_count = case_duplicate_count(c.id)
    FROM targets
   WHERE c.id = targets.id;
  RETURN NULL;
END;
$$;

CREATE FUNCTION sync_complaint_dup_counts_upd()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  WITH ids AS (
    SELECT complaint_id AS id FROM old_rows
    UNION
    SELECT candidate_id AS id FROM old_rows
    UNION
    SELECT complaint_id AS id FROM new_rows
    UNION
    SELECT candidate_id AS id FROM new_rows
  ),
  targets AS MATERIALIZED (
    SELECT c.id FROM complaints c
     JOIN ids ON ids.id = c.id
     ORDER BY c.id ASC
     FOR NO KEY UPDATE
  )
  UPDATE complaints c
     SET duplicate_count = case_duplicate_count(c.id)
    FROM targets
   WHERE c.id = targets.id;
  RETURN NULL;
END;
$$;

CREATE FUNCTION sync_complaint_dup_counts_del()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  WITH ids AS (
    SELECT complaint_id AS id FROM old_rows
    UNION
    SELECT candidate_id AS id FROM old_rows
  ),
  targets AS MATERIALIZED (
    SELECT c.id FROM complaints c
     JOIN ids ON ids.id = c.id
     ORDER BY c.id ASC
     FOR NO KEY UPDATE
  )
  UPDATE complaints c
     SET duplicate_count = case_duplicate_count(c.id)
    FROM targets
   WHERE c.id = targets.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER complaint_dup_candidates_ins_sync
  AFTER INSERT ON complaint_duplicate_candidates
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION sync_complaint_dup_counts_ins();

CREATE TRIGGER complaint_dup_candidates_upd_sync
  AFTER UPDATE ON complaint_duplicate_candidates
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION sync_complaint_dup_counts_upd();

CREATE TRIGGER complaint_dup_candidates_del_sync
  AFTER DELETE ON complaint_duplicate_candidates
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION sync_complaint_dup_counts_del();

CREATE FUNCTION sync_complaint_dup_counts_on_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;

  IF (OLD.status <> 'rejected') IS DISTINCT FROM (NEW.status <> 'rejected') THEN
    WITH targets AS MATERIALIZED (
      SELECT c.id FROM complaints c
       WHERE c.id IN (
         SELECT candidate_id FROM complaint_duplicate_candidates WHERE complaint_id = NEW.id
         UNION
         SELECT complaint_id FROM complaint_duplicate_candidates WHERE candidate_id = NEW.id
       )
       ORDER BY c.id ASC
       FOR NO KEY UPDATE
    )
    UPDATE complaints c
       SET duplicate_count = case_duplicate_count(c.id)
      FROM targets
     WHERE c.id = targets.id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER complaints_dup_count_status_sync
  AFTER UPDATE OF status ON complaints
  FOR EACH ROW EXECUTE FUNCTION sync_complaint_dup_counts_on_status();

-- 2. Indexable fail-closed RLS helper & rewritten qa_complaints view (D93).
CREATE FUNCTION qa_allowed_wards()
RETURNS ward_code[]
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  raw text := nullif(pg_catalog.current_setting('app.allowed_wards', true), '');
BEGIN
  IF raw IS NULL THEN
    RETURN '{}'::ward_code[];
  END IF;
  RETURN pg_catalog.string_to_array(raw, ',')::ward_code[];
EXCEPTION
  WHEN invalid_text_representation THEN
    RETURN '{}'::ward_code[];
END;
$$;

REVOKE ALL ON FUNCTION qa_allowed_wards() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION qa_allowed_wards() TO wardpravah_qa, wardpravah_app;

DROP POLICY qa_ward_isolation ON complaints;
CREATE POLICY qa_ward_isolation ON complaints
  FOR SELECT TO wardpravah_qa
  USING (ward = ANY(qa_allowed_wards()));

DROP VIEW qa_complaints;
CREATE VIEW qa_complaints WITH (security_invoker = true, security_barrier = true) AS
SELECT id,
       tracking_number,
       status,
       (status NOT IN ('rejected', 'closed')) AS is_pending,
       source,
       description,
       description_en,
       ward,
       type,
       suggested_type,
       department,
       severity,
       suggested_severity,
       priority_override,
       priority_override_reason,
       urgency,
       case_priority_score(
         urgency, priority_override, status, deadline_at, deadline_hours,
         repeat_count,
         duplicate_count
       ) AS priority_score,
       repeat_count,
       duplicate_count,
       (assigned_at IS NOT NULL) AS has_assigned_officer,
       assigned_at,
       deadline_at,
       deadline_hours,
       deadline_urgent,
       suggested_deadline_urgent,
       overdue_at,
       (status NOT IN ('rejected', 'closed') AND deadline_at IS NOT NULL AND (overdue_at IS NOT NULL OR deadline_at <= now())) AS overdue,
       case_time_left_seconds(status, deadline_at) AS time_left_seconds,
       ST_X(location) AS lng,
       ST_Y(location) AS lat,
       hold_reason,
       flag_reason,
       flag_note,
       return_reason,
       ward_return_reason,
       completion_return_reason,
       duplicate_of_id,
       ai_emergency,
       ai_emergency_reason,
       ai_other_agency,
       ai_other_agency_name,
       ai_other_agency_reason,
       emergency_referred_at,
       emergency_service,
       created_at,
       closed_at
  FROM complaints;

GRANT SELECT ON qa_complaints TO wardpravah_qa;

-- 3. Batch audit helper for overdue sweeper (preserves per-row audit_chain trigger in 1 DB roundtrip).
CREATE FUNCTION record_overdue_audit_batch(p_rows jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT target, old_value, new_value
      FROM jsonb_to_recordset(p_rows) AS x(target text, old_value jsonb, new_value jsonb)
  LOOP
    INSERT INTO audit_log (actor_id, actor, action, target, old_value, new_value, address)
    VALUES (NULL, 'server', 'case_overdue', r.target, r.old_value, r.new_value, NULL);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION record_overdue_audit_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_overdue_audit_batch(jsonb) TO wardpravah_app;

-- 4. Missing hot indexes.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX refresh_tokens_session_id_idx ON refresh_tokens (session_id);
CREATE INDEX complaint_photos_inspection_idx ON complaint_photos (inspection_id) WHERE inspection_id IS NOT NULL;
CREATE INDEX user_wards_ward_user_idx ON user_wards (ward, user_id);

CREATE INDEX complaint_photos_sha256_created_idx ON complaint_photos (sha256, created_at, id);
DROP INDEX complaint_photos_sha256_idx;

CREATE INDEX complaints_overdue_sweep_id_idx
  ON complaints (deadline_at, id)
  WHERE overdue_at IS NULL AND deadline_at IS NOT NULL AND status NOT IN ('rejected', 'closed');
DROP INDEX complaints_overdue_sweep_idx;

CREATE INDEX complaints_officer_open_idx
  ON complaints (officer_id)
  WHERE status IN ('assigned', 'inspected', 'approved', 'completion_review');

CREATE INDEX complaints_ward_location_gist_idx
  ON complaints USING gist (ward, (location::geography));

-- 5. Safe missing CHECK constraints.
ALTER TABLE complaint_photos
  ADD CONSTRAINT complaint_photos_kind_fk_check CHECK (
    (kind = 'complaint' AND inspection_id IS NULL AND completion_id IS NULL)
    OR (kind = 'inspection' AND inspection_id IS NOT NULL AND completion_id IS NULL)
    OR (kind = 'completion' AND inspection_id IS NULL AND completion_id IS NOT NULL)
  ),
  ADD CONSTRAINT complaint_photos_bytes_positive CHECK (bytes > 0);

ALTER TABLE complaints
  ADD CONSTRAINT complaints_accuracy_non_negative CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
  ADD CONSTRAINT complaints_suggestion_conf_range CHECK (suggestion_confidence IS NULL OR (suggestion_confidence >= 0 AND suggestion_confidence <= 1)),
  ADD CONSTRAINT complaints_tracking_format CHECK (tracking_number ~ '^WP-[0-9]{4}-[0-9]+$');

ALTER TABLE users
  ADD CONSTRAINT users_failed_attempts_non_negative CHECK (failed_attempts >= 0);

ALTER TABLE otp_codes
  ADD CONSTRAINT otp_codes_attempts_non_negative CHECK (attempts >= 0);

ALTER TABLE completions
  ADD CONSTRAINT completions_ward_decision_valid CHECK (ward_decision IS NULL OR ward_decision IN ('approved', 'returned'));

ALTER TABLE rules
  ADD CONSTRAINT rules_pdf_page_positive CHECK (pdf_page > 0);

-- migrate:down
ALTER TABLE rules DROP CONSTRAINT rules_pdf_page_positive;
ALTER TABLE completions DROP CONSTRAINT completions_ward_decision_valid;
ALTER TABLE otp_codes DROP CONSTRAINT otp_codes_attempts_non_negative;
ALTER TABLE users DROP CONSTRAINT users_failed_attempts_non_negative;
ALTER TABLE complaints
  DROP CONSTRAINT complaints_tracking_format,
  DROP CONSTRAINT complaints_suggestion_conf_range,
  DROP CONSTRAINT complaints_accuracy_non_negative;
ALTER TABLE complaint_photos
  DROP CONSTRAINT complaint_photos_bytes_positive,
  DROP CONSTRAINT complaint_photos_kind_fk_check;

DROP INDEX complaints_ward_location_gist_idx;
DROP INDEX complaints_officer_open_idx;

CREATE INDEX complaints_overdue_sweep_idx
  ON complaints (deadline_at)
  WHERE overdue_at IS NULL AND deadline_at IS NOT NULL AND status NOT IN ('rejected', 'closed');
DROP INDEX complaints_overdue_sweep_id_idx;

CREATE INDEX complaint_photos_sha256_idx ON complaint_photos (sha256);
DROP INDEX complaint_photos_sha256_created_idx;

DROP INDEX user_wards_ward_user_idx;
DROP INDEX complaint_photos_inspection_idx;
DROP INDEX refresh_tokens_session_id_idx;
DROP INDEX sessions_expires_at_idx;

REVOKE EXECUTE ON FUNCTION record_overdue_audit_batch(jsonb) FROM wardpravah_app;
DROP FUNCTION record_overdue_audit_batch(jsonb);

REVOKE SELECT ON qa_complaints FROM wardpravah_qa;
DROP VIEW qa_complaints;
CREATE VIEW qa_complaints WITH (security_invoker = true, security_barrier = true) AS
SELECT id,
       tracking_number,
       status,
       (status NOT IN ('rejected', 'closed')) AS is_pending,
       source,
       description,
       description_en,
       ward,
       type,
       suggested_type,
       department,
       severity,
       suggested_severity,
       priority_override,
       priority_override_reason,
       urgency,
       case_priority_score(
         urgency, priority_override, status, deadline_at, deadline_hours,
         case_spot_repeat_count(id, ward, location, created_at),
         case_duplicate_count(id)
       ) AS priority_score,
       case_spot_repeat_count(id, ward, location, created_at) AS repeat_count,
       case_duplicate_count(id) AS duplicate_count,
       (assigned_at IS NOT NULL) AS has_assigned_officer,
       assigned_at,
       deadline_at,
       deadline_hours,
       deadline_urgent,
       suggested_deadline_urgent,
       overdue_at,
       (status NOT IN ('rejected', 'closed') AND deadline_at IS NOT NULL AND (overdue_at IS NOT NULL OR deadline_at <= now())) AS overdue,
       case_time_left_seconds(status, deadline_at) AS time_left_seconds,
       ST_X(location) AS lng,
       ST_Y(location) AS lat,
       hold_reason,
       flag_reason,
       flag_note,
       return_reason,
       ward_return_reason,
       completion_return_reason,
       duplicate_of_id,
       ai_emergency,
       ai_emergency_reason,
       ai_other_agency,
       ai_other_agency_name,
       ai_other_agency_reason,
       emergency_referred_at,
       emergency_service,
       created_at,
       closed_at
  FROM complaints;
GRANT SELECT ON qa_complaints TO wardpravah_qa;

DROP POLICY qa_ward_isolation ON complaints;
CREATE POLICY qa_ward_isolation ON complaints
  FOR SELECT TO wardpravah_qa
  USING (
    coalesce(nullif(current_setting('app.allowed_wards', true), ''), '') <> ''
    AND ward::text = ANY(string_to_array(current_setting('app.allowed_wards', true), ','))
  );

REVOKE EXECUTE ON FUNCTION qa_allowed_wards() FROM wardpravah_qa, wardpravah_app;
DROP FUNCTION qa_allowed_wards();

DROP TRIGGER complaints_dup_count_status_sync ON complaints;
DROP FUNCTION sync_complaint_dup_counts_on_status();
DROP TRIGGER complaint_dup_candidates_del_sync ON complaint_duplicate_candidates;
DROP TRIGGER complaint_dup_candidates_upd_sync ON complaint_duplicate_candidates;
DROP TRIGGER complaint_dup_candidates_ins_sync ON complaint_duplicate_candidates;
DROP FUNCTION sync_complaint_dup_counts_del();
DROP FUNCTION sync_complaint_dup_counts_upd();
DROP FUNCTION sync_complaint_dup_counts_ins();
DROP TRIGGER complaints_repeat_count_sync ON complaints;
DROP FUNCTION sync_complaint_repeat_counts();

REVOKE SELECT (repeat_count, duplicate_count) ON complaints FROM wardpravah_qa;
ALTER TABLE complaints
  DROP COLUMN duplicate_count,
  DROP COLUMN repeat_count;
