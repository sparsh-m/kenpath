-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'ward_question_asked';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wardpravah_qa') THEN
    CREATE ROLE wardpravah_qa;
  END IF;
END $$;

-- Row-Level Security on case tables: wardpravah_app retains full access; wardpravah_qa is fail-closed to app.allowed_wards (D85).
ALTER TABLE complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE ward_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaint_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaint_duplicate_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY app_all ON complaints FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);
CREATE POLICY app_all ON inspections FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);
CREATE POLICY app_all ON ward_reviews FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);
CREATE POLICY app_all ON completions FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);
CREATE POLICY app_all ON complaint_rules FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);
CREATE POLICY app_all ON complaint_duplicate_candidates FOR ALL TO wardpravah_app USING (true) WITH CHECK (true);

CREATE POLICY qa_ward_isolation ON complaints
  FOR SELECT TO wardpravah_qa
  USING (
    coalesce(nullif(current_setting('app.allowed_wards', true), ''), '') <> ''
    AND ward::text = ANY(string_to_array(current_setting('app.allowed_wards', true), ','))
  );

CREATE POLICY qa_ward_isolation ON inspections
  FOR SELECT TO wardpravah_qa
  USING (EXISTS (SELECT 1 FROM complaints c WHERE c.id = inspections.complaint_id));

CREATE POLICY qa_ward_isolation ON ward_reviews
  FOR SELECT TO wardpravah_qa
  USING (EXISTS (SELECT 1 FROM complaints c WHERE c.id = ward_reviews.complaint_id));

CREATE POLICY qa_ward_isolation ON completions
  FOR SELECT TO wardpravah_qa
  USING (EXISTS (SELECT 1 FROM complaints c WHERE c.id = completions.complaint_id));

CREATE POLICY qa_ward_isolation ON complaint_rules
  FOR SELECT TO wardpravah_qa
  USING (EXISTS (SELECT 1 FROM complaints c WHERE c.id = complaint_rules.complaint_id));

CREATE POLICY qa_ward_isolation ON complaint_duplicate_candidates
  FOR SELECT TO wardpravah_qa
  USING (
    EXISTS (SELECT 1 FROM complaints c WHERE c.id = complaint_duplicate_candidates.complaint_id)
    AND EXISTS (SELECT 1 FROM complaints c WHERE c.id = complaint_duplicate_candidates.candidate_id)
  );

-- Reference tables and column-scoped SELECT excluding citizen PII, staff/user IDs, auth tables, and embeddings (D85, D89).
GRANT SELECT ON wards, designations, departments, categories, complaint_types,
  rule_documents, rule_complaint_types TO wardpravah_qa;
GRANT SELECT (key, document, section, kind, summary, text, pdf_page, note, checked) ON rules TO wardpravah_qa;

GRANT SELECT (
  id, tracking_number, status, source, description, description_en, location, accuracy_m,
  ward, type, suggested_type, suggestion, suggestion_confidence, suggestion_model,
  department, checklist, severity, suggested_severity, priority_override, priority_override_reason,
  priority_override_at, urgency, urgency_model, assigned_at, deadline_at, deadline_hours,
  deadline_urgent, suggested_deadline_urgent, overdue_at, hold_reason, flag_reason, flag_note,
  return_reason, ward_return_reason, completion_return_reason, duplicate_of_id,
  ai_flag_status, ai_emergency, ai_emergency_reason, ai_other_agency, ai_other_agency_name,
  ai_other_agency_reason, ai_flag_model, ai_flags_checked_at, emergency_referred_at,
  emergency_service, emergency_note, rule_match_status, rule_match_model, rules_matched_at,
  translation_model, embedding_model, created_at, closed_at
) ON complaints TO wardpravah_qa;

GRANT SELECT (
  id, complaint_id, checklist_results, remarks, severity, estimated_cost, supplier_ref,
  ai_gaps, ai_draft, ai_model, report, submitted_at, created_at, updated_at
) ON inspections TO wardpravah_qa;

GRANT SELECT (
  id, complaint_id, inspection_id, decision, reason, order_text, duplicate_of_id,
  ai_status, ai_summary, ai_contradictions, ai_order_draft, ai_model, ai_generated_at,
  decided_at, created_at, updated_at
) ON ward_reviews TO wardpravah_qa;

GRANT SELECT (
  id, complaint_id, note, ai_status, ai_improvement, ai_improvement_note, ai_model,
  ward_decision, ward_reason, ward_decided_at, submitted_at
) ON completions TO wardpravah_qa;

GRANT SELECT (
  complaint_id, rule_key, source, status, candidate_method, similarity, confidence,
  model, suggested_at, decided_at, created_at, updated_at
) ON complaint_rules TO wardpravah_qa;

GRANT SELECT ON complaint_duplicate_candidates TO wardpravah_qa;

GRANT EXECUTE ON FUNCTION case_time_left_seconds(complaint_status, timestamptz) TO wardpravah_qa;
GRANT EXECUTE ON FUNCTION case_spot_repeat_count(bigint, ward_code, geometry, timestamptz) TO wardpravah_qa;
GRANT EXECUTE ON FUNCTION case_duplicate_count(bigint) TO wardpravah_qa;
GRANT EXECUTE ON FUNCTION case_priority_score(real, severity, complaint_status, timestamptz, integer, integer, integer) TO wardpravah_qa;

REVOKE ALL ON users, user_wards, sessions, refresh_tokens, sign_in_failures,
  audit_log, otp_codes, complaint_photos, case_history, settings FROM wardpravah_qa;

-- Security-invoker + security-barrier phone-stripped views for Ward Officer Q&A (D85, D87, D89).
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

CREATE VIEW qa_inspections WITH (security_invoker = true, security_barrier = true) AS
SELECT id, complaint_id, checklist_results, remarks, severity, estimated_cost, supplier_ref,
       ai_gaps, ai_draft, report, submitted_at, created_at, updated_at
  FROM inspections;

CREATE VIEW qa_ward_reviews WITH (security_invoker = true, security_barrier = true) AS
SELECT id, complaint_id, inspection_id, decision, reason, order_text, duplicate_of_id,
       ai_status, ai_summary, ai_contradictions, ai_order_draft, decided_at, created_at, updated_at
  FROM ward_reviews;

CREATE VIEW qa_completions WITH (security_invoker = true, security_barrier = true) AS
SELECT id, complaint_id, note, ai_status, ai_improvement, ai_improvement_note,
       ward_decision, ward_reason, ward_decided_at, submitted_at
  FROM completions;

CREATE VIEW qa_complaint_rules WITH (security_invoker = true, security_barrier = true) AS
SELECT complaint_id, rule_key, source, status, candidate_method, similarity, confidence,
       suggested_at, decided_at, created_at, updated_at
  FROM complaint_rules;

GRANT SELECT ON qa_complaints, qa_inspections, qa_ward_reviews, qa_completions, qa_complaint_rules TO wardpravah_qa;

-- migrate:down
REVOKE SELECT ON qa_complaints, qa_inspections, qa_ward_reviews, qa_completions, qa_complaint_rules FROM wardpravah_qa;
DROP VIEW qa_complaint_rules, qa_completions, qa_ward_reviews, qa_inspections, qa_complaints;

REVOKE EXECUTE ON FUNCTION case_priority_score(real, severity, complaint_status, timestamptz, integer, integer, integer) FROM wardpravah_qa;
REVOKE EXECUTE ON FUNCTION case_duplicate_count(bigint) FROM wardpravah_qa;
REVOKE EXECUTE ON FUNCTION case_spot_repeat_count(bigint, ward_code, geometry, timestamptz) FROM wardpravah_qa;
REVOKE EXECUTE ON FUNCTION case_time_left_seconds(complaint_status, timestamptz) FROM wardpravah_qa;

REVOKE SELECT ON complaint_duplicate_candidates, complaint_rules, completions, ward_reviews, inspections, complaints FROM wardpravah_qa;
REVOKE SELECT ON wards, designations, departments, categories, complaint_types, rule_documents, rules, rule_complaint_types FROM wardpravah_qa;

DROP POLICY qa_ward_isolation ON complaint_duplicate_candidates;
DROP POLICY qa_ward_isolation ON complaint_rules;
DROP POLICY qa_ward_isolation ON completions;
DROP POLICY qa_ward_isolation ON ward_reviews;
DROP POLICY qa_ward_isolation ON inspections;
DROP POLICY qa_ward_isolation ON complaints;

DROP POLICY app_all ON complaint_duplicate_candidates;
DROP POLICY app_all ON complaint_rules;
DROP POLICY app_all ON completions;
DROP POLICY app_all ON ward_reviews;
DROP POLICY app_all ON inspections;
DROP POLICY app_all ON complaints;

ALTER TABLE complaint_duplicate_candidates DISABLE ROW LEVEL SECURITY;
ALTER TABLE complaint_rules DISABLE ROW LEVEL SECURITY;
ALTER TABLE completions DISABLE ROW LEVEL SECURITY;
ALTER TABLE ward_reviews DISABLE ROW LEVEL SECURITY;
ALTER TABLE inspections DISABLE ROW LEVEL SECURITY;
ALTER TABLE complaints DISABLE ROW LEVEL SECURITY;

DROP ROLE wardpravah_qa;
-- PostgreSQL cannot remove the added audit_action value.
