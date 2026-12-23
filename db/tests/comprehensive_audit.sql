-- Comprehensive SQL Database Audit Suite (Categories B, C, D, E).
-- Standalone and fully rolled back: safe to run against a seeded database with zero side effects.
-- Run via: psql -U postgres -d wardpravah -v ON_ERROR_STOP=1 -f db/tests/comprehensive_audit.sql
\set ON_ERROR_STOP on
\pset pager off

BEGIN;

-- ============================================================================
-- Helper functions in pg_temp (automatically dropped at end of session)
-- ============================================================================
CREATE FUNCTION pg_temp.plan_has_seq_scan(
  p_node jsonb,
  p_rel text
) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  WITH RECURSIVE tree(n) AS (
    SELECT p_node
    UNION ALL
    SELECT child
      FROM tree, jsonb_array_elements(coalesce(n->'Plans', '[]'::jsonb)) AS child
  )
  SELECT EXISTS (
    SELECT 1
      FROM tree
     WHERE n->>'Node Type' = 'Seq Scan'
       AND n->>'Relation Name' = p_rel
  )
$$;

CREATE FUNCTION pg_temp.plan_uses_index(
  p_node jsonb,
  p_rel text,
  p_index text DEFAULT NULL
) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  WITH RECURSIVE tree(n) AS (
    SELECT p_node
    UNION ALL
    SELECT child
      FROM tree, jsonb_array_elements(coalesce(n->'Plans', '[]'::jsonb)) AS child
  )
  SELECT EXISTS (
    SELECT 1
      FROM tree
     WHERE n->>'Node Type' IN ('Index Scan', 'Index Only Scan', 'Bitmap Index Scan')
       AND (p_index IS NULL OR n->>'Index Name' = p_index)
       AND (
         n->>'Relation Name' = p_rel
         OR (n->>'Node Type' = 'Bitmap Index Scan' AND n->>'Index Name' LIKE p_rel || '%')
       )
  )
$$;

CREATE FUNCTION pg_temp.expect_sql_error(
  p_sql text,
  p_expected_sqlstate text,
  p_label text,
  p_role text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_msg text;
BEGIN
  BEGIN
    IF p_role IS NOT NULL THEN
      EXECUTE format('SET LOCAL ROLE %I', p_role);
    END IF;
    EXECUTE p_sql;
    IF p_role IS NOT NULL THEN
      RESET ROLE;
    END IF;
    RAISE EXCEPTION 'AUDIT FAIL [%]: expected SQLSTATE %, but query succeeded: %', p_label, p_expected_sqlstate, p_sql;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      RESET ROLE;
      IF v_state <> p_expected_sqlstate THEN
        RAISE EXCEPTION 'AUDIT FAIL [%]: expected SQLSTATE %, got % (%): %',
          p_label, p_expected_sqlstate, v_state, v_msg, p_sql;
      END IF;
  END;
END;
$$;

CREATE FUNCTION pg_temp.expect_role_ok(
  p_role text,
  p_sql text,
  p_label text
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_msg text;
BEGIN
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql;
    RESET ROLE;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      RESET ROLE;
      RAISE EXCEPTION 'AUDIT FAIL [%]: role % failed with % (%): %',
        p_label, p_role, v_state, v_msg, p_sql;
  END;
END;
$$;

-- ============================================================================
-- CATEGORY B: Constraints, FKs, Partial Unique Indexes & Triggers
-- ============================================================================
DO $$
DECLARE
  v_cit_id bigint;
  v_fo1_id bigint;
  v_fo2_id bigint;
  v_wo_id bigint;
  v_c1 bigint;
  v_c2 bigint;
  v_c3 bigint;
  v_c_far bigint;
  v_c_old bigint;
  v_c_gn bigint;
  v_insp_draft bigint;
  v_insp_sub bigint;
  v_comp_id bigint;
  v_photo_comp uuid;
  v_photo_insp_draft uuid;
  v_photo_insp_sub uuid;
  v_photo_compl uuid;
  v_bad_id bigint;
  v_cnt integer;
  v_last_id bigint;
  v_last_db_user text;
BEGIN
  -- Seed local fixtures inside this rolled-back transaction.
  INSERT INTO users (role, whatsapp_number)
  VALUES ('citizen', '+919820099901')
  RETURNING id INTO v_cit_id;

  INSERT INTO users (role, name, staff_id, password_hash, designation, department)
  VALUES
    ('field_officer', 'Audit FO 1', 'AUDIT_FO1', crypt('Pass@12345', gen_salt('bf', 4)), 'junior_engineer', 'roads_traffic')
  RETURNING id INTO v_fo1_id;

  INSERT INTO users (role, name, staff_id, password_hash, designation, department)
  VALUES
    ('field_officer', 'Audit FO 2', 'AUDIT_FO2', crypt('Pass@12345', gen_salt('bf', 4)), 'junior_engineer', 'roads_traffic')
  RETURNING id INTO v_fo2_id;

  INSERT INTO users (role, name, staff_id, password_hash, designation)
  VALUES
    ('ward_officer', 'Audit WO', 'AUDIT_WO', crypt('Pass@12345', gen_salt('bf', 4)), 'assistant_commissioner')
  RETURNING id INTO v_wo_id;

  -- 1. CHECK constraints: users
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role, whatsapp_number) VALUES ('citizen', '9820099902')$q$,
    '23514', 'users.whatsapp_number missing +country');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role, whatsapp_number, staff_id) VALUES ('citizen', '+919820099902', 'X')$q$,
    '23514', 'users.citizen_signs_in_by_whatsapp forbids staff_id');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role) VALUES ('citizen')$q$,
    '23514', 'users.citizen_signs_in_by_whatsapp requires whatsapp_number');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role, name, staff_id, password_hash) VALUES ('ward_officer', 'A', 'X1', 'h')$q$,
    '23514', 'users.staff_signs_in_by_password requires designation');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role, name, staff_id, password_hash, designation) VALUES ('field_officer', 'A', 'X2', 'h', 'junior_engineer')$q$,
    '23514', 'users.field_officer_has_department');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO users (role, whatsapp_number, failed_attempts) VALUES ('citizen', '+919820099903', -1)$q$,
    '23514', 'users_failed_attempts_non_negative');

  -- 2. CHECK constraints: otp_codes
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO otp_codes (phone, code_hash, expires_at) VALUES ('+12025550100', '\x01', now())$q$,
    '23514', 'otp_codes.phone must be +91[6-9]...');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO otp_codes (phone, code_hash, expires_at, attempts) VALUES ('+919820099904', '\x01', now(), -1)$q$,
    '23514', 'otp_codes_attempts_non_negative');

  -- 3. CHECK constraints: complaint_types
  PERFORM pg_temp.expect_sql_error(
    $q$UPDATE complaint_types SET deadline_hours = 0 WHERE code = 'pothole'$q$,
    '23514', 'complaint_types.deadline_hours > 0');
  PERFORM pg_temp.expect_sql_error(
    $q$UPDATE complaint_types SET alternate_department = department WHERE code = 'pothole'$q$,
    '23514', 'complaint_types.alternate_department <> department');

  -- 4. CHECK constraints: complaints
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, description)
           VALUES ('WP-2026-99001', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 1001))$q$, v_cit_id),
    '23514', 'complaints.description <= 1000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, description_en)
           VALUES ('WP-2026-99002', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 2001))$q$, v_cit_id),
    '23514', 'complaints.description_en <= 2000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, caller_name)
           VALUES ('WP-2026-99003', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 101))$q$, v_cit_id),
    '23514', 'complaints.caller_name <= 100');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, caller_phone)
           VALUES ('WP-2026-99004', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', '+911234567890')$q$, v_cit_id),
    '23514', 'complaints.caller_phone format');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, urgency)
           VALUES ('WP-2026-99005', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', -0.01)$q$, v_cit_id),
    '23514', 'complaints.urgency >= 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, urgency)
           VALUES ('WP-2026-99006', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', 1.01)$q$, v_cit_id),
    '23514', 'complaints.urgency <= 1');
  PERFORM pg_temp.expect_sql_error(
    $q$INSERT INTO complaints (tracking_number, citizen_id, source, location, ward, suggestion)
       VALUES ('WP-2026-99007', NULL, 'online', ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off')$q$,
    '23514', 'complaints.online_has_citizen');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, deadline_hours)
           VALUES ('WP-2026-99008', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', 0)$q$, v_cit_id),
    '23514', 'complaints.deadline_hours > 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, accuracy_m)
           VALUES ('WP-2026-99009', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', -1)$q$, v_cit_id),
    '23514', 'complaints_accuracy_non_negative');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, suggestion_confidence)
           VALUES ('WP-2026-99010', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', 1.2)$q$, v_cit_id),
    '23514', 'complaints_suggestion_conf_range');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion)
           VALUES ('BAD-FORMAT', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off')$q$, v_cit_id),
    '23514', 'complaints_tracking_format');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, hold_reason)
           VALUES ('WP-2026-99011', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.hold_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, flag_note)
           VALUES ('WP-2026-99012', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.flag_note <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, return_reason)
           VALUES ('WP-2026-99013', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.return_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, ward_return_reason)
           VALUES ('WP-2026-99014', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.ward_return_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, completion_return_reason)
           VALUES ('WP-2026-99015', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.completion_return_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, ai_emergency_reason)
           VALUES ('WP-2026-99016', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.ai_emergency_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, ai_other_agency_name)
           VALUES ('WP-2026-99017', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 101))$q$, v_cit_id),
    '23514', 'complaints.ai_other_agency_name <= 100');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, ai_other_agency_reason)
           VALUES ('WP-2026-99018', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.ai_other_agency_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, emergency_service)
           VALUES ('WP-2026-99019', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 101))$q$, v_cit_id),
    '23514', 'complaints.emergency_service <= 100');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, emergency_note)
           VALUES ('WP-2026-99020', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.emergency_note <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, priority_override_reason)
           VALUES ('WP-2026-99021', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', repeat('a', 501))$q$, v_cit_id),
    '23514', 'complaints.priority_override_reason <= 500');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, repeat_count)
           VALUES ('WP-2026-99022', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', -1)$q$, v_cit_id),
    '23514', 'complaints.repeat_count >= 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion, duplicate_count)
           VALUES ('WP-2026-99023', %s, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', -1)$q$, v_cit_id),
    '23514', 'complaints.duplicate_count >= 0');

  -- Insert valid complaints for FK, trigger, inspection, review, completion & photo checks.
  -- c1, c2, c3 are within 50m and 90d in K/W; c_far is >50m away in K/W; c_old is >90d ago in K/W; c_gn is in G/N.
  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99101', v_cit_id, 'assigned', ST_SetSRID(ST_Point(72.82700, 19.13600), 4326), 'K/W', 'off', now() - interval '5 days')
  RETURNING id INTO v_c1;

  PERFORM pg_temp.expect_sql_error(
    format($q$UPDATE complaints SET duplicate_of_id = id WHERE id = %s$q$, v_c1),
    '23514', 'complaints.duplicate_not_self');

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99102', v_cit_id, 'filed', ST_SetSRID(ST_Point(72.82710, 19.13605), 4326), 'K/W', 'off', now() - interval '4 days')
  RETURNING id INTO v_c2;

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99103', v_cit_id, 'filed', ST_SetSRID(ST_Point(72.82715, 19.13608), 4326), 'K/W', 'off', now() - interval '3 days')
  RETURNING id INTO v_c3;

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99104', v_cit_id, 'filed', ST_SetSRID(ST_Point(72.82950, 19.13600), 4326), 'K/W', 'off', now() - interval '3 days')
  RETURNING id INTO v_c_far;

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99105', v_cit_id, 'filed', ST_SetSRID(ST_Point(72.82700, 19.13600), 4326), 'K/W', 'off', now() - interval '120 days')
  RETURNING id INTO v_c_old;

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, created_at)
  VALUES ('WP-2026-99106', v_cit_id, 'filed', ST_SetSRID(ST_Point(72.83830, 19.02690), 4326), 'G/N', 'off', now() - interval '2 days')
  RETURNING id INTO v_c_gn;

  -- Trigger parity: repeat_count after inserts (c1, c2, c3 each have 2 neighbors; far/old/gn have 0).
  ASSERT (SELECT bool_and(repeat_count = case_spot_repeat_count(id, ward, location, created_at))
            FROM complaints WHERE id IN (v_c1, v_c2, v_c3, v_c_far, v_c_old, v_c_gn)),
    'repeat_count parity failed after inserts';
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c1) = 2, 'c1 repeat_count should be 2';
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c_far) = 0, 'c_far repeat_count should be 0';
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c_old) = 0, 'c_old repeat_count should be 0';

  -- Reject c3 -> c1 & c2 drop to 1; unreject c3 -> back to 2.
  UPDATE complaints SET status = 'rejected' WHERE id = v_c3;
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c1) = 1, 'c1 repeat_count should drop to 1 when c3 rejected';
  ASSERT (SELECT bool_and(repeat_count = case_spot_repeat_count(id, ward, location, created_at))
            FROM complaints WHERE id IN (v_c1, v_c2, v_c3)),
    'repeat_count parity failed on reject';

  UPDATE complaints SET status = 'assigned' WHERE id = v_c3;
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c1) = 2, 'c1 repeat_count should return to 2 when c3 unrejected';
  ASSERT (SELECT bool_and(repeat_count = case_spot_repeat_count(id, ward, location, created_at))
            FROM complaints WHERE id IN (v_c1, v_c2, v_c3)),
    'repeat_count parity failed on unreject';

  -- Move c3 >50m away -> c1 drops to 1; move c3 back -> c1 returns to 2; delete c3 -> c1 drops to 1.
  UPDATE complaints SET location = ST_SetSRID(ST_Point(72.82950, 19.13600), 4326) WHERE id = v_c3;
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c1) = 1, 'c1 repeat_count should drop when c3 moves away';
  ASSERT (SELECT bool_and(repeat_count = case_spot_repeat_count(id, ward, location, created_at))
            FROM complaints WHERE id IN (v_c1, v_c2, v_c3, v_c_far)),
    'repeat_count parity failed on location update';

  UPDATE complaints SET location = ST_SetSRID(ST_Point(72.82715, 19.13608), 4326) WHERE id = v_c3;
  DELETE FROM complaints WHERE id = v_c3;
  ASSERT (SELECT repeat_count FROM complaints WHERE id = v_c1) = 1, 'c1 repeat_count should drop when c3 deleted';
  ASSERT (SELECT bool_and(repeat_count = case_spot_repeat_count(id, ward, location, created_at))
            FROM complaints WHERE id IN (v_c1, v_c2)),
    'repeat_count parity failed on delete';

  -- Trigger parity: duplicate_count (insert, reverse-pair dedup, partner reject/unreject, update, delete).
  INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
  VALUES (v_c1, v_c2, 0.91, 12.5, 'vector_spatial');
  ASSERT (SELECT duplicate_count FROM complaints WHERE id = v_c1) = 1
     AND (SELECT duplicate_count FROM complaints WHERE id = v_c2) = 1,
    'duplicate_count should be 1 on both endpoints';

  INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
  VALUES (v_c2, v_c1, 0.91, 12.5, 'vector_spatial');
  ASSERT (SELECT duplicate_count FROM complaints WHERE id = v_c1) = 1
     AND (SELECT duplicate_count FROM complaints WHERE id = v_c2) = 1,
    'reverse duplicate edge must not double-count';

  UPDATE complaints SET status = 'rejected' WHERE id = v_c2;
  ASSERT (SELECT duplicate_count FROM complaints WHERE id = v_c1) = 0,
    'duplicate_count should drop to 0 when partner rejected';
  ASSERT (SELECT bool_and(duplicate_count = case_duplicate_count(id)) FROM complaints WHERE id IN (v_c1, v_c2)),
    'duplicate_count parity failed on partner reject';

  UPDATE complaints SET status = 'filed' WHERE id = v_c2;
  ASSERT (SELECT duplicate_count FROM complaints WHERE id = v_c1) = 1,
    'duplicate_count should restore to 1 when partner unrejected';

  DELETE FROM complaint_duplicate_candidates WHERE complaint_id = v_c2 AND candidate_id = v_c1;
  UPDATE complaint_duplicate_candidates SET candidate_id = v_c_far WHERE complaint_id = v_c1 AND candidate_id = v_c2;
  ASSERT (SELECT duplicate_count FROM complaints WHERE id = v_c2) = 0
     AND (SELECT duplicate_count FROM complaints WHERE id = v_c_far) = 1,
    'duplicate_count parity failed on candidate_id update';

  DELETE FROM complaint_duplicate_candidates WHERE complaint_id = v_c1 AND candidate_id = v_c_far;
  ASSERT (SELECT bool_and(duplicate_count = case_duplicate_count(id)) FROM complaints WHERE id IN (v_c1, v_c2, v_c_far)),
    'duplicate_count parity failed on delete';

  -- 5. CHECK constraints: complaint_duplicate_candidates
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
           VALUES (%s, %s, 0.5, 10, 'vector_spatial')$q$, v_c1, v_c1),
    '23514', 'complaint_duplicate_candidates self-link');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
           VALUES (%s, %s, 1.05, 10, 'vector_spatial')$q$, v_c1, v_c2),
    '23514', 'complaint_duplicate_candidates similarity <= 1');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
           VALUES (%s, %s, -1.05, 10, 'vector_spatial')$q$, v_c1, v_c2),
    '23514', 'complaint_duplicate_candidates similarity >= -1');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
           VALUES (%s, %s, 0.8, -1, 'vector_spatial')$q$, v_c1, v_c2),
    '23514', 'complaint_duplicate_candidates distance_m >= 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
           VALUES (%s, %s, 0.8, 10, 'manual')$q$, v_c1, v_c2),
    '23514', 'complaint_duplicate_candidates match_method enum');

  -- 6. CHECK & partial unique index: inspections
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO inspections (complaint_id, officer_id, severity, remarks)
           VALUES (%s, %s, 'medium', repeat('a', 2001))$q$, v_c1, v_fo1_id),
    '23514', 'inspections.remarks <= 2000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO inspections (complaint_id, officer_id, severity, estimated_cost)
           VALUES (%s, %s, 'medium', -0.01)$q$, v_c1, v_fo1_id),
    '23514', 'inspections.estimated_cost >= 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO inspections (complaint_id, officer_id, severity, supplier_ref)
           VALUES (%s, %s, 'medium', repeat('a', 101))$q$, v_c1, v_fo1_id),
    '23514', 'inspections.supplier_ref <= 100');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO inspections (complaint_id, officer_id, severity, report)
           VALUES (%s, %s, 'medium', repeat('a', 4001))$q$, v_c1, v_fo1_id),
    '23514', 'inspections.report <= 4000');

  INSERT INTO inspections (complaint_id, officer_id, severity, report, submitted_at)
  VALUES (v_c1, v_fo1_id, 'medium', 'submitted report', now())
  RETURNING id INTO v_insp_sub;

  INSERT INTO inspections (complaint_id, officer_id, severity, report, submitted_at)
  VALUES (v_c1, v_fo1_id, 'high', 'draft report', NULL)
  RETURNING id INTO v_insp_draft;

  -- Second open draft for same (complaint_id, officer_id) must fail; different officer succeeds.
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO inspections (complaint_id, officer_id, severity) VALUES (%s, %s, 'low')$q$, v_c1, v_fo1_id),
    '23505', 'inspections_one_draft');
  INSERT INTO inspections (complaint_id, officer_id, severity) VALUES (v_c1, v_fo2_id, 'low');

  -- 7. CHECK & partial unique index: ward_reviews
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, ward_officer_id, reason)
           VALUES (%s, %s, repeat('a', 1001))$q$, v_c1, v_wo_id),
    '23514', 'ward_reviews.reason <= 1000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, ward_officer_id, order_text)
           VALUES (%s, %s, repeat('a', 4001))$q$, v_c1, v_wo_id),
    '23514', 'ward_reviews.order_text <= 4000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, ward_officer_id, duplicate_of_id)
           VALUES (%s, %s, %s)$q$, v_c1, v_wo_id, v_c1),
    '23514', 'ward_reviews.duplicate_of_id <> complaint_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, ward_officer_id, decision, decided_at)
           VALUES (%s, %s, 'approved', NULL)$q$, v_c1, v_wo_id),
    '23514', 'ward_review_decision_complete (decision without decided_at)');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, ward_officer_id, decision, decided_at)
           VALUES (%s, %s, NULL, now())$q$, v_c1, v_wo_id),
    '23514', 'ward_review_decision_complete (decided_at without decision)');

  INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id, decision, order_text, decided_at)
  VALUES (v_c1, v_insp_sub, v_wo_id, 'approved', 'Order 1', now());
  INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id)
  VALUES (v_c1, v_insp_sub, v_wo_id);
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id)
           VALUES (%s, %s, %s)$q$, v_c1, v_insp_sub, v_wo_id),
    '23505', 'ward_reviews_one_open');

  -- 8. CHECK constraints: completions
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, note)
           VALUES (%s, %s, repeat('a', 2001))$q$, v_c1, v_fo1_id),
    '23514', 'completions.note <= 2000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, ai_improvement)
           VALUES (%s, %s, 'same')$q$, v_c1, v_fo1_id),
    '23514', 'completions.ai_improvement enum');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, ward_reason)
           VALUES (%s, %s, repeat('a', 1001))$q$, v_c1, v_fo1_id),
    '23514', 'completions.ward_reason <= 1000');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, ward_decision, ward_decided_at)
           VALUES (%s, %s, 'approved', NULL)$q$, v_c1, v_fo1_id),
    '23514', 'completion_ward_decision_complete (decision without decided_at)');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, ward_decision, ward_decided_at)
           VALUES (%s, %s, NULL, now())$q$, v_c1, v_fo1_id),
    '23514', 'completion_ward_decision_complete (decided_at without decision)');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO completions (complaint_id, officer_id, ward_decision, ward_decided_at)
           VALUES (%s, %s, 'rejected', now())$q$, v_c1, v_fo1_id),
    '23514', 'completions_ward_decision_valid rejects rejected');

  INSERT INTO completions (complaint_id, officer_id, ai_improvement, ward_decision, ward_decided_at)
  VALUES (v_c1, v_fo1_id, 'improved', 'approved', now())
  RETURNING id INTO v_comp_id;

  -- 9. CHECK constraints: rules & complaint_rules
  PERFORM pg_temp.expect_sql_error(
    $q$UPDATE rules SET pdf_page = 0 WHERE key = 'mmc:61'$q$,
    '23514', 'rules_pdf_page_positive');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status)
           VALUES (%s, 'mmc:61', 'bot', 'suggested')$q$, v_c1),
    '23514', 'complaint_rules.source');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status)
           VALUES (%s, 'mmc:61', 'ai', 'pending')$q$, v_c1),
    '23514', 'complaint_rules.status');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status, candidate_method)
           VALUES (%s, 'mmc:61', 'ai', 'suggested', 'regex')$q$, v_c1),
    '23514', 'complaint_rules.candidate_method');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status, similarity)
           VALUES (%s, 'mmc:61', 'ai', 'suggested', 1.1)$q$, v_c1),
    '23514', 'complaint_rules.similarity <= 1');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status, confidence)
           VALUES (%s, 'mmc:61', 'ai', 'suggested', 1.1)$q$, v_c1),
    '23514', 'complaint_rules.confidence <= 1');

  -- 10. CHECK constraints: complaint_photos (including all 6 invalid kind_fk_check combos)
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256)
           VALUES (%s, 'image/webp', 100, '\x01')$q$, v_c1),
    '23514', 'complaint_photos.content_type');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256)
           VALUES (%s, 'image/jpeg', 0, '\x01')$q$, v_c1),
    '23514', 'complaint_photos_bytes_positive');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, capture_source)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'gallery')$q$, v_c1),
    '23514', 'complaint_photos.capture_source');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, capture_accuracy_m)
           VALUES (%s, 'image/jpeg', 100, '\x01', -1)$q$, v_c1),
    '23514', 'complaint_photos.capture_accuracy_m >= 0');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, capture_distance_m)
           VALUES (%s, 'image/jpeg', 100, '\x01', -0.1)$q$, v_c1),
    '23514', 'complaint_photos.capture_distance_m >= 0');

  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'complaint', %s)$q$, v_c1, v_insp_draft),
    '23514', 'kind_fk_check: complaint + inspection_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, completion_id)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'complaint', %s)$q$, v_c1, v_comp_id),
    '23514', 'kind_fk_check: complaint + completion_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'inspection')$q$, v_c1),
    '23514', 'kind_fk_check: inspection without inspection_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id, completion_id)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'inspection', %s, %s)$q$, v_c1, v_insp_draft, v_comp_id),
    '23514', 'kind_fk_check: inspection + completion_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'completion')$q$, v_c1),
    '23514', 'kind_fk_check: completion without completion_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id, completion_id)
           VALUES (%s, 'image/jpeg', 100, '\x01', 'completion', %s, %s)$q$, v_c1, v_insp_draft, v_comp_id),
    '23514', 'kind_fk_check: completion + inspection_id');

  -- 11. All 5 branches of complaint_photo_delete_guard
  INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind)
  VALUES (v_c1, 'image/jpeg', 100, '\x11', 'complaint') RETURNING id INTO v_photo_comp;

  INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id)
  VALUES (v_c1, 'image/jpeg', 100, '\x12', 'inspection', v_insp_sub) RETURNING id INTO v_photo_insp_sub;

  INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id)
  VALUES (v_c1, 'image/jpeg', 100, '\x13', 'inspection', v_insp_draft) RETURNING id INTO v_photo_insp_draft;

  INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, completion_id)
  VALUES (v_c1, 'image/jpeg', 100, '\x14', 'completion', v_comp_id) RETURNING id INTO v_photo_compl;

  -- Branch 1: complaint photo -> refused
  PERFORM pg_temp.expect_sql_error(
    format($q$DELETE FROM complaint_photos WHERE id = %L$q$, v_photo_comp),
    '42501', 'photo_delete_guard branch 1: complaint photo');
  -- Branch 2: completion photo -> refused
  PERFORM pg_temp.expect_sql_error(
    format($q$DELETE FROM complaint_photos WHERE id = %L$q$, v_photo_compl),
    '42501', 'photo_delete_guard branch 2: completion photo');
  -- Branch 3: submitted inspection photo -> refused
  PERFORM pg_temp.expect_sql_error(
    format($q$DELETE FROM complaint_photos WHERE id = %L$q$, v_photo_insp_sub),
    '42501', 'photo_delete_guard branch 3: submitted inspection photo');
  -- Branch 5: parent inspection cascade delete (is_open NULL -> COALESCE(is_open,false)=false) -> refused
  PERFORM pg_temp.expect_sql_error(
    format($q$DELETE FROM inspections WHERE id = %s$q$, v_insp_draft),
    '42501', 'photo_delete_guard branch 5: cascade delete from inspections');
  -- Branch 4: direct delete of unsubmitted draft inspection photo -> succeeds
  DELETE FROM complaint_photos WHERE id = v_photo_insp_draft;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  ASSERT v_cnt = 1, 'photo_delete_guard branch 4: draft inspection photo should be deletable';

  -- 12. Foreign keys
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaints (tracking_number, citizen_id, location, ward, suggestion)
           VALUES ('WP-2026-99099', 99999999, ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off')$q$),
    '23503', 'FK complaints.citizen_id');
  PERFORM pg_temp.expect_sql_error(
    format($q$INSERT INTO complaint_rules (complaint_id, rule_key, source, status)
           VALUES (%s, 'nonexistent:1', 'manual', 'accepted')$q$, v_c1),
    '23503', 'FK complaint_rules.rule_key');

  -- 13. audit_log tamper resistance & chain trigger
  INSERT INTO audit_log (id, actor_id, actor, action, target, new_value, db_user, previous_checksum, checksum)
  VALUES (999999, NULL, 'server', 'case_overdue', 'WP-2026-99101', '{"test":true}'::jsonb, 'spoofed', '\x00', '\x00')
  RETURNING id, db_user INTO v_last_id, v_last_db_user;
  ASSERT v_last_id <> 999999 AND v_last_db_user = session_user, 'audit_chain must override id and db_user';
  ASSERT audit_first_broken() IS NULL, 'audit_first_broken() must be NULL after insert';

  PERFORM pg_temp.expect_sql_error(
    format($q$UPDATE audit_log SET actor = 'tamper' WHERE id = %s$q$, v_last_id),
    '42501', 'audit_log UPDATE refused even as postgres');
  PERFORM pg_temp.expect_sql_error(
    format($q$DELETE FROM audit_log WHERE id = %s$q$, v_last_id),
    '42501', 'audit_log DELETE refused even as postgres');
  PERFORM pg_temp.expect_sql_error(
    $q$TRUNCATE audit_log$q$,
    '42501', 'audit_log TRUNCATE refused even as postgres');
END $$;

\echo CATEGORY B PASSED

-- ============================================================================
-- CATEGORY C: Exhaustive Role Privilege Matrix
-- ============================================================================
CREATE ROLE audit_nobody NOLOGIN;

DO $$
DECLARE
  v_cit_id bigint;
  v_fo_id bigint;
  v_c1 bigint;
  v_insp_id bigint;
  v_wr_id bigint;
  v_comp_id bigint;
  v_role text;
  v_tbl text;
  v_col text;
  v_qa_view text;
BEGIN
  INSERT INTO users (role, whatsapp_number) VALUES ('citizen', '+919820099911') RETURNING id INTO v_cit_id;
  INSERT INTO users (role, name, staff_id, password_hash, designation, department)
  VALUES ('field_officer', 'Matrix FO', 'MAT_FO', crypt('Pass@12345', gen_salt('bf', 4)), 'junior_engineer', 'roads_traffic')
  RETURNING id INTO v_fo_id;
  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion, officer_id)
  VALUES ('WP-2026-99201', v_cit_id, 'assigned', ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off', v_fo_id)
  RETURNING id INTO v_c1;
  INSERT INTO inspections (complaint_id, officer_id, severity) VALUES (v_c1, v_fo_id, 'medium') RETURNING id INTO v_insp_id;
  INSERT INTO ward_reviews (complaint_id, inspection_id) VALUES (v_c1, v_insp_id) RETURNING id INTO v_wr_id;
  INSERT INTO completions (complaint_id, officer_id) VALUES (v_c1, v_fo_id) RETURNING id INTO v_comp_id;
  INSERT INTO complaint_rules (complaint_id, rule_key, source, status) VALUES (v_c1, 'mmc:61', 'manual', 'accepted');
  INSERT INTO complaint_photos (complaint_id, content_type, bytes, sha256, kind, inspection_id)
  VALUES (v_c1, 'image/jpeg', 100, '\x21', 'inspection', v_insp_id);

  -- 1. Reference tables
  FOREACH v_tbl IN ARRAY ARRAY['wards','designations','departments','categories','complaint_types','rule_documents','rule_complaint_types'] LOOP
    PERFORM pg_temp.expect_role_ok('wardpravah_app', format('SELECT 1 FROM %I LIMIT 1', v_tbl), 'app SELECT ' || v_tbl);
    PERFORM pg_temp.expect_role_ok('wardpravah_qa', format('SELECT 1 FROM %I LIMIT 1', v_tbl), 'qa SELECT ' || v_tbl);
    PERFORM pg_temp.expect_sql_error(format('SELECT 1 FROM %I LIMIT 1', v_tbl), '42501', 'auditor denied ' || v_tbl, 'auditor');
    PERFORM pg_temp.expect_sql_error(format('SELECT 1 FROM %I LIMIT 1', v_tbl), '42501', 'PUBLIC denied ' || v_tbl, 'audit_nobody');
    FOREACH v_role IN ARRAY ARRAY['wardpravah_app','wardpravah_qa','auditor','audit_nobody'] LOOP
      PERFORM pg_temp.expect_sql_error(format('DELETE FROM %I WHERE false', v_tbl), '42501', v_role || ' DELETE denied ' || v_tbl, v_role);
    END LOOP;
  END LOOP;

  -- 2. rules: app can SELECT & update embedding cols ONLY; qa can SELECT non-embedding cols ONLY
  PERFORM pg_temp.expect_role_ok('wardpravah_app', $q$SELECT key, text FROM rules LIMIT 1$q$, 'app SELECT rules');
  PERFORM pg_temp.expect_role_ok('wardpravah_app', $q$UPDATE rules SET embedding_model = embedding_model WHERE key = 'mmc:61'$q$, 'app UPDATE rules.embedding_model');
  PERFORM pg_temp.expect_sql_error($q$UPDATE rules SET text = 'tamper' WHERE key = 'mmc:61'$q$, '42501', 'app UPDATE rules.text denied', 'wardpravah_app');
  PERFORM pg_temp.expect_sql_error($q$UPDATE rules SET checked = true WHERE key = 'mmc:61'$q$, '42501', 'app UPDATE rules.checked denied', 'wardpravah_app');
  PERFORM pg_temp.expect_role_ok('wardpravah_qa', $q$SELECT key, document, section, kind, summary, text, pdf_page, note, checked FROM rules LIMIT 1$q$, 'qa SELECT rules non-embedding');
  FOREACH v_col IN ARRAY ARRAY['embedding','embedding_model','embedded_at'] LOOP
    PERFORM pg_temp.expect_sql_error(format('SELECT %I FROM rules LIMIT 1', v_col), '42501', 'qa denied rules.' || v_col, 'wardpravah_qa');
  END LOOP;
  PERFORM pg_temp.expect_sql_error($q$SELECT 1 FROM rules LIMIT 1$q$, '42501', 'auditor denied rules', 'auditor');
  PERFORM pg_temp.expect_sql_error($q$SELECT 1 FROM rules LIMIT 1$q$, '42501', 'PUBLIC denied rules', 'audit_nobody');

  -- 3. Auth, PII & settings tables denied to auditor, wardpravah_qa, PUBLIC
  FOREACH v_tbl IN ARRAY ARRAY['users','user_wards','sessions','refresh_tokens','sign_in_failures','otp_codes','settings','complaint_photos','case_history'] LOOP
    PERFORM pg_temp.expect_role_ok('wardpravah_app', format('SELECT 1 FROM %I LIMIT 1', v_tbl), 'app SELECT ' || v_tbl);
    FOREACH v_role IN ARRAY ARRAY['auditor','wardpravah_qa','audit_nobody'] LOOP
      PERFORM pg_temp.expect_sql_error(format('SELECT 1 FROM %I LIMIT 1', v_tbl), '42501', v_role || ' denied ' || v_tbl, v_role);
    END LOOP;
  END LOOP;

  -- App expected DML boundaries on auth/workflow tables
  PERFORM pg_temp.expect_sql_error($q$DELETE FROM users WHERE false$q$, '42501', 'app DELETE users denied', 'wardpravah_app');
  PERFORM pg_temp.expect_sql_error($q$DELETE FROM complaints WHERE false$q$, '42501', 'app DELETE complaints denied', 'wardpravah_app');
  PERFORM pg_temp.expect_sql_error($q$UPDATE complaint_photos SET bytes = 1 WHERE false$q$, '42501', 'app UPDATE complaint_photos denied', 'wardpravah_app');
  PERFORM pg_temp.expect_role_ok('wardpravah_app', format('DELETE FROM complaint_rules WHERE complaint_id = %s AND false', v_c1), 'app DELETE complaint_rules allowed');

  -- 4. audit_log split (D24)
  PERFORM pg_temp.expect_role_ok('wardpravah_app', $q$INSERT INTO audit_log (actor, action, target) VALUES ('server', 'signed_in', 'TEST')$q$, 'app INSERT audit_log');
  PERFORM pg_temp.expect_sql_error($q$SELECT 1 FROM audit_log LIMIT 1$q$, '42501', 'app SELECT audit_log denied', 'wardpravah_app');
  PERFORM pg_temp.expect_role_ok('auditor', $q$SELECT 1 FROM audit_log LIMIT 1$q$, 'auditor SELECT audit_log');
  PERFORM pg_temp.expect_sql_error($q$INSERT INTO audit_log (actor, action) VALUES ('x', 'signed_in')$q$, '42501', 'auditor INSERT audit_log denied', 'auditor');
  PERFORM pg_temp.expect_sql_error($q$SELECT 1 FROM audit_log LIMIT 1$q$, '42501', 'qa SELECT audit_log denied', 'wardpravah_qa');
  PERFORM pg_temp.expect_sql_error($q$SELECT 1 FROM audit_log LIMIT 1$q$, '42501', 'PUBLIC SELECT audit_log denied', 'audit_nobody');

  -- 5. wardpravah_qa sensitive column exclusions across workflow tables (D89)
  FOREACH v_col IN ARRAY ARRAY['citizen_id','registered_by','caller_name','caller_phone','officer_id','embedding','emergency_referred_by','priority_override_by'] LOOP
    PERFORM pg_temp.expect_sql_error(format('SELECT %I FROM complaints LIMIT 1', v_col), '42501', 'qa denied complaints.' || v_col, 'wardpravah_qa');
  END LOOP;
  PERFORM pg_temp.expect_sql_error($q$SELECT officer_id FROM inspections LIMIT 1$q$, '42501', 'qa denied inspections.officer_id', 'wardpravah_qa');
  PERFORM pg_temp.expect_sql_error($q$SELECT ward_officer_id FROM ward_reviews LIMIT 1$q$, '42501', 'qa denied ward_reviews.ward_officer_id', 'wardpravah_qa');
  PERFORM pg_temp.expect_sql_error($q$SELECT officer_id FROM completions LIMIT 1$q$, '42501', 'qa denied completions.officer_id', 'wardpravah_qa');
  PERFORM pg_temp.expect_sql_error($q$SELECT ward_officer_id FROM completions LIMIT 1$q$, '42501', 'qa denied completions.ward_officer_id', 'wardpravah_qa');
  PERFORM pg_temp.expect_sql_error($q$SELECT decided_by FROM complaint_rules LIMIT 1$q$, '42501', 'qa denied complaint_rules.decided_by', 'wardpravah_qa');

  -- 6. qa_* views restricted strictly to wardpravah_qa
  FOREACH v_qa_view IN ARRAY ARRAY['qa_complaints','qa_inspections','qa_ward_reviews','qa_completions','qa_complaint_rules'] LOOP
    PERFORM pg_temp.expect_role_ok('wardpravah_qa', format('SELECT 1 FROM %I LIMIT 1', v_qa_view), 'qa SELECT ' || v_qa_view);
    FOREACH v_role IN ARRAY ARRAY['wardpravah_app','auditor','audit_nobody'] LOOP
      PERFORM pg_temp.expect_sql_error(format('SELECT 1 FROM %I LIMIT 1', v_qa_view), '42501', v_role || ' denied ' || v_qa_view, v_role);
    END LOOP;
  END LOOP;

  -- 7. Functions privilege matrix
  PERFORM pg_temp.expect_role_ok('auditor', $q$SELECT audit_first_broken()$q$, 'auditor EXECUTE audit_first_broken');
  FOREACH v_role IN ARRAY ARRAY['wardpravah_app','wardpravah_qa','audit_nobody'] LOOP
    PERFORM pg_temp.expect_sql_error($q$SELECT audit_first_broken()$q$, '42501', v_role || ' denied audit_first_broken', v_role);
  END LOOP;

  FOREACH v_role IN ARRAY ARRAY['wardpravah_app','auditor','audit_nobody'] LOOP
    PERFORM pg_temp.expect_sql_error($q$SELECT qa_set_context(ARRAY['K/W']::ward_code[], 3000)$q$, '42501', v_role || ' denied qa_set_context', v_role);
  END LOOP;

  FOREACH v_role IN ARRAY ARRAY['wardpravah_app','auditor','wardpravah_qa','audit_nobody'] LOOP
    PERFORM pg_temp.expect_sql_error($q$SELECT pg_catalog.set_config('app.allowed_wards', 'G/N', true)$q$, '42501', v_role || ' denied pg_catalog.set_config', v_role);
  END LOOP;

  PERFORM pg_temp.expect_role_ok('wardpravah_app', $q$SELECT record_overdue_audit_batch('[]'::jsonb)$q$, 'app EXECUTE record_overdue_audit_batch');
  FOREACH v_role IN ARRAY ARRAY['auditor','wardpravah_qa','audit_nobody'] LOOP
    PERFORM pg_temp.expect_sql_error($q$SELECT record_overdue_audit_batch('[]'::jsonb)$q$, '42501', v_role || ' denied record_overdue_audit_batch', v_role);
  END LOOP;
END $$;

\echo CATEGORY C PASSED

-- ============================================================================
-- CATEGORY D: Adversarial PostgreSQL RLS & Security-Barrier Tests
-- ============================================================================
DO $$
DECLARE
  v_cit_id bigint;
  v_fo_id bigint;
  v_kw_id bigint;
  v_gn_id bigint;
  v_a_id bigint;
  v_cnt integer;
  v_state text;
BEGIN
  INSERT INTO users (role, whatsapp_number) VALUES ('citizen', '+919820099921') RETURNING id INTO v_cit_id;
  INSERT INTO users (role, name, staff_id, password_hash, designation, department)
  VALUES ('field_officer', 'RLS FO', 'RLS_FO', crypt('Pass@12345', gen_salt('bf', 4)), 'junior_engineer', 'roads_traffic')
  RETURNING id INTO v_fo_id;

  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion)
  VALUES ('WP-2026-99301', v_cit_id, 'assigned', ST_SetSRID(ST_Point(72.8270, 19.1360), 4326), 'K/W', 'off') RETURNING id INTO v_kw_id;
  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion)
  VALUES ('WP-2026-99302', v_cit_id, 'assigned', ST_SetSRID(ST_Point(72.8383, 19.0269), 4326), 'G/N', 'off') RETURNING id INTO v_gn_id;
  INSERT INTO complaints (tracking_number, citizen_id, status, location, ward, suggestion)
  VALUES ('WP-2026-99303', v_cit_id, 'assigned', ST_SetSRID(ST_Point(72.8147, 18.9067), 4326), 'A', 'off') RETURNING id INTO v_a_id;

  INSERT INTO inspections (complaint_id, officer_id, severity) VALUES (v_kw_id, v_fo_id, 'medium'), (v_gn_id, v_fo_id, 'high'), (v_a_id, v_fo_id, 'low');
  INSERT INTO ward_reviews (complaint_id) VALUES (v_kw_id), (v_gn_id), (v_a_id);
  INSERT INTO completions (complaint_id, officer_id) VALUES (v_kw_id, v_fo_id), (v_gn_id, v_fo_id), (v_a_id, v_fo_id);
  INSERT INTO complaint_rules (complaint_id, rule_key, source, status) VALUES (v_kw_id, 'mmc:61', 'manual', 'accepted'), (v_gn_id, 'mmc:61', 'manual', 'accepted'), (v_a_id, 'mmc:61', 'manual', 'accepted');
  -- Cross-ward duplicate edge (K/W <-> G/N) and same-ward edge.
  INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
  VALUES (v_kw_id, v_gn_id, 0.88, 12000, 'vector_spatial');

  -- 1. Unset, empty, and invalid app.allowed_wards fail closed (0 rows across all 5 qa_* views + dup edges)
  FOREACH v_state IN ARRAY ARRAY['__UNSET__', '', 'INVALID_WARD', 'K/W,BAD'] LOOP
    BEGIN
      IF v_state = '__UNSET__' THEN
        PERFORM pg_catalog.set_config('app.allowed_wards', '', true);
      ELSE
        PERFORM pg_catalog.set_config('app.allowed_wards', v_state, true);
      END IF;
      SET LOCAL ROLE wardpravah_qa;
      ASSERT (SELECT count(*) FROM qa_complaints) = 0, 'fail-closed qa_complaints for ' || v_state;
      ASSERT (SELECT count(*) FROM qa_inspections) = 0, 'fail-closed qa_inspections for ' || v_state;
      ASSERT (SELECT count(*) FROM qa_ward_reviews) = 0, 'fail-closed qa_ward_reviews for ' || v_state;
      ASSERT (SELECT count(*) FROM qa_completions) = 0, 'fail-closed qa_completions for ' || v_state;
      ASSERT (SELECT count(*) FROM qa_complaint_rules) = 0, 'fail-closed qa_complaint_rules for ' || v_state;
      ASSERT (SELECT count(*) FROM complaint_duplicate_candidates) = 0, 'fail-closed dup candidates for ' || v_state;
      RESET ROLE;
      RAISE EXCEPTION '__subtx_done' USING ERRCODE = 'P9999';
    EXCEPTION WHEN SQLSTATE 'P9999' THEN
      RESET ROLE;
    END;
  END LOOP;

  -- 2. Single-ward isolation + cross-ward edge hiding + security_barrier probe + function probing
  BEGIN
    SET LOCAL ROLE wardpravah_qa;
    PERFORM qa_set_context(ARRAY['K/W']::ward_code[], 3000);

    -- Only K/W visible across all 5 qa_* views and direct tables.
    ASSERT (SELECT count(DISTINCT ward) = 1 AND min(ward::text) = 'K/W' FROM qa_complaints), 'single-ward qa_complaints';
    ASSERT (SELECT count(*) FROM qa_complaints WHERE id IN (v_gn_id, v_a_id)) = 0, 'G/N and A hidden in qa_complaints';
    ASSERT (SELECT count(*) FROM qa_inspections WHERE complaint_id IN (v_gn_id, v_a_id)) = 0, 'G/N and A hidden in qa_inspections';
    ASSERT (SELECT count(*) FROM qa_ward_reviews WHERE complaint_id IN (v_gn_id, v_a_id)) = 0, 'G/N and A hidden in qa_ward_reviews';
    ASSERT (SELECT count(*) FROM qa_completions WHERE complaint_id IN (v_gn_id, v_a_id)) = 0, 'G/N and A hidden in qa_completions';
    ASSERT (SELECT count(*) FROM qa_complaint_rules WHERE complaint_id IN (v_gn_id, v_a_id)) = 0, 'G/N and A hidden in qa_complaint_rules';

    -- Cross-ward duplicate edge (K/W <-> G/N) must be hidden when only K/W is allowed.
    ASSERT (SELECT count(*) FROM complaint_duplicate_candidates WHERE complaint_id = v_kw_id AND candidate_id = v_gn_id) = 0,
      'cross-ward duplicate edge must be hidden when only K/W is allowed';

    -- Cross-ward probing via case_spot_repeat_count & case_duplicate_count must return 0 for hidden G/N case.
    ASSERT case_spot_repeat_count(0, 'G/N'::ward_code, ST_SetSRID(ST_Point(72.8383, 19.0269), 4326), now()) = 0,
      'case_spot_repeat_count must not leak hidden G/N rows';
    ASSERT case_duplicate_count(v_kw_id) = 0,
      'case_duplicate_count must not count cross-ward G/N duplicate edge';

    -- security_barrier division-by-zero side-channel probe: must NOT evaluate 1/0 on hidden G/N rows.
    SELECT count(*) INTO v_cnt
      FROM qa_complaints
     WHERE (1 / CASE WHEN ward::text = 'G/N' THEN 0 ELSE 1 END) = 1;
    ASSERT v_cnt >= 1, 'security_barrier probe on qa_complaints should succeed for K/W';

    SELECT count(*) INTO v_cnt
      FROM qa_inspections
     WHERE (1 / CASE WHEN complaint_id = v_gn_id THEN 0 ELSE 1 END) = 1;
    ASSERT v_cnt >= 1, 'security_barrier probe on qa_inspections should succeed for K/W';

    -- One-shot lock enforcement & set_config denial.
    RESET ROLE;
    PERFORM pg_temp.expect_sql_error(
      $q$SELECT qa_set_context(ARRAY['G/N']::ward_code[], 3000)$q$,
      'P0001', 'qa_set_context one-shot lock', 'wardpravah_qa');
    PERFORM pg_temp.expect_sql_error(
      $q$SELECT pg_catalog.set_config('app.allowed_wards', 'G/N', true)$q$,
      '42501', 'wardpravah_qa set_config denied', 'wardpravah_qa');

    RAISE EXCEPTION '__subtx_done' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN
    RESET ROLE;
  END;

  -- Verify the division-by-zero probe DOES fire when G/N IS allowed (proving the probe is valid).
  BEGIN
    SET LOCAL ROLE wardpravah_qa;
    PERFORM qa_set_context(ARRAY['G/N']::ward_code[], 3000);
    BEGIN
      PERFORM count(*) FROM qa_complaints WHERE (1 / CASE WHEN ward::text = 'G/N' THEN 0 ELSE 1 END) = 1;
      RAISE EXCEPTION 'AUDIT FAIL: probe should have hit division_by_zero when G/N is allowed';
    EXCEPTION WHEN division_by_zero THEN
      NULL;
    END;
    RESET ROLE;
    RAISE EXCEPTION '__subtx_done' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN
    RESET ROLE;
  END;

  -- 3. Multi-ward isolation (K/W + G/N): exposes K/W, G/N, and cross-ward edge, still hides A.
  BEGIN
    SET LOCAL ROLE wardpravah_qa;
    PERFORM qa_set_context(ARRAY['K/W','G/N']::ward_code[], 3000);
    ASSERT (SELECT count(*) FROM qa_complaints WHERE id IN (v_kw_id, v_gn_id)) = 2, 'multi-ward sees K/W and G/N';
    ASSERT (SELECT count(*) FROM qa_complaints WHERE id = v_a_id) = 0, 'multi-ward still hides A';
    ASSERT (SELECT count(*) FROM complaint_duplicate_candidates WHERE complaint_id = v_kw_id AND candidate_id = v_gn_id) = 1,
      'multi-ward sees K/W<->G/N duplicate edge when both wards allowed';
    RESET ROLE;
    RAISE EXCEPTION '__subtx_done' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN
    RESET ROLE;
  END;

  -- 4. Empty array to qa_set_context refused.
  PERFORM pg_temp.expect_sql_error(
    $q$SELECT qa_set_context(ARRAY[]::ward_code[], 3000)$q$,
    'P0001', 'qa_set_context empty array refused', 'wardpravah_qa');
END $$;

\echo CATEGORY D PASSED

-- ============================================================================
-- CATEGORY E: Scale (3,000 Complaints + 5,000 Sessions) & EXPLAIN Assertions
-- ============================================================================
DO $$
DECLARE
  v_cit_id bigint;
  v_fo_id bigint;
  v_plan jsonb;
  v_root jsonb;
  v_ms numeric;
  v_rt_idx_before bigint;
  v_rt_seq_before bigint;
  v_rt_idx_after bigint;
  v_rt_seq_after bigint;
  v_t0 timestamptz;
  v_del_ms numeric;
BEGIN
  INSERT INTO users (role, whatsapp_number) VALUES ('citizen', '+919820099931') RETURNING id INTO v_cit_id;
  INSERT INTO users (role, name, staff_id, password_hash, designation, department)
  VALUES ('field_officer', 'Scale FO', 'SCALE_FO', crypt('Pass@12345', gen_salt('bf', 4)), 'junior_engineer', 'roads_traffic')
  RETURNING id INTO v_fo_id;

  -- 3,000 synthetic complaints across 4 wards (20% K/W, 27% G/N, 27% A, 26% H/W) & 365 days.
  WITH gen AS (
    SELECT g AS i,
           (ARRAY['K/W','G/N','A','H/W'])[CASE
             WHEN g <= 600 THEN 1
             WHEN g <= 1400 THEN 2
             WHEN g <= 2200 THEN 3
             ELSE 4
           END]::ward_code AS w,
           (ARRAY['filed','assigned','returned','on_hold','flagged','inspected','approved','completion_review','rejected','closed'])[1 + (g % 10)]::complaint_status AS st,
           CASE
             WHEN g <= 600 THEN ST_SetSRID(ST_Point(72.8270 + ((g % 30) - 15) * 0.001, 19.1360 + (((g / 30) % 20) - 10) * 0.001), 4326)
             WHEN g <= 1400 THEN ST_SetSRID(ST_Point(72.8383 + ((g % 25) - 12) * 0.001, 19.0269 + (((g / 25) % 20) - 10) * 0.001), 4326)
             WHEN g <= 2200 THEN ST_SetSRID(ST_Point(72.8147 + ((g % 25) - 12) * 0.0005, 18.9067 + (((g / 25) % 20) - 10) * 0.0005), 4326)
             ELSE ST_SetSRID(ST_Point(72.8300 + ((g % 25) - 12) * 0.0008, 19.0600 + (((g / 25) % 20) - 10) * 0.0008), 4326)
           END AS loc,
           now() - ((g % 365) || ' days')::interval AS c_at
      FROM generate_series(1, 3000) AS g
  )
  INSERT INTO complaints (
    tracking_number, citizen_id, status, description, location, ward,
    type, department, severity, suggestion, urgency, officer_id, deadline_at, deadline_hours, overdue_at, created_at
  )
  SELECT
    'WP-2026-' || (800000 + i),
    v_cit_id,
    st,
    'Synthetic complaint #' || i,
    loc,
    w,
    'pothole'::complaint_type_code,
    'roads_traffic'::department_code,
    'medium'::severity,
    'off'::suggestion_status,
    ((i % 100) / 100.0)::real,
    CASE WHEN w = 'K/W' AND st IN ('assigned', 'approved', 'inspected', 'completion_review') AND i % 3 = 0 THEN v_fo_id ELSE NULL END,
    CASE
      WHEN st IN ('assigned', 'approved') AND i % 4 = 0 THEN now() - interval '2 hours'
      WHEN st IN ('assigned', 'approved', 'filed') THEN now() + interval '24 hours'
      ELSE NULL
    END,
    48,
    NULL,
    c_at
  FROM gen;

  -- 5,000 sessions (4,800 future active + 200 expired = 4% selectivity, per D99) + 5,000 refresh_tokens.
  WITH s AS (
    INSERT INTO sessions (user_id, expires_at)
    SELECT v_fo_id,
           CASE WHEN g <= 200 THEN now() - interval '1 hour' ELSE now() + interval '4 hours' END
      FROM generate_series(1, 5000) AS g
    RETURNING id
  )
  INSERT INTO refresh_tokens (token_hash, session_id)
  SELECT sha256(convert_to(id::text, 'UTF8')), id
    FROM s;

  ANALYZE complaints;
  ANALYZE sessions;
  ANALYZE refresh_tokens;

  -- 1. listCases (CO queue: K/W + filed/returned/on_hold)
  EXECUTE $q$
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT c.id, c.tracking_number,
           case_priority_score(c.urgency, c.priority_override, c.status, c.deadline_at, c.deadline_hours, c.repeat_count, c.duplicate_count) AS priority_score
      FROM complaints c
     WHERE c.ward = ANY(ARRAY['K/W']::ward_code[])
       AND c.status = ANY(ARRAY['filed','returned','on_hold']::complaint_status[])
     ORDER BY (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) DESC,
              CASE c.priority_override WHEN 'high' THEN 2 WHEN 'low' THEN 0 ELSE 1 END DESC,
              (c.urgency IS NOT NULL OR c.priority_override IS NOT NULL) DESC,
              priority_score DESC,
              c.deadline_at ASC NULLS LAST,
              c.created_at ASC
     LIMIT 50 OFFSET 0
  $q$ INTO v_plan;
  v_root := v_plan->0->'Plan';
  v_ms := (v_plan->0->>'Execution Time')::numeric;
  ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'complaints'), format('listCases must not Seq Scan complaints: %s', v_root);
  ASSERT pg_temp.plan_uses_index(v_root, 'complaints', 'complaints_ward_status_idx'),
    format('listCases must use complaints_ward_status_idx: %s', v_root);
  ASSERT v_ms < 150, format('listCases exceeded 150 ms (%s ms)', v_ms);

  -- 2. listFieldCases (FO queue: officer_id + K/W + assigned)
  EXECUTE format($q$
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT c.id, c.tracking_number
      FROM complaints c
     WHERE c.officer_id = %s
       AND c.ward = ANY(ARRAY['K/W']::ward_code[])
       AND c.status = ANY(ARRAY['assigned']::complaint_status[])
     ORDER BY c.created_at ASC
     LIMIT 50
  $q$, v_fo_id) INTO v_plan;
  v_root := v_plan->0->'Plan';
  v_ms := (v_plan->0->>'Execution Time')::numeric;
  ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'complaints'), format('listFieldCases must not Seq Scan complaints: %s', v_root);
  ASSERT pg_temp.plan_uses_index(v_root, 'complaints', 'complaints_officer_id_status_idx')
      OR pg_temp.plan_uses_index(v_root, 'complaints', 'complaints_officer_open_idx'),
    format('listFieldCases must use officer index: %s', v_root);
  ASSERT v_ms < 150, format('listFieldCases exceeded 150 ms (%s ms)', v_ms);

  -- 3. listRepeatSpots (ST_ClusterDBSCAN 90d query in K/W)
  EXECUTE $q$
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT c.id,
           ST_ClusterDBSCAN(ST_Transform(c.location, 32643), eps := 50, minpoints := 2)
             OVER (PARTITION BY c.ward, coalesce(c.type::text, c.suggested_type::text, '_unknown')) AS spatial_cid
      FROM complaints c
     WHERE c.ward = ANY(ARRAY['K/W']::ward_code[])
       AND c.status <> 'rejected'
       AND c.created_at >= now() - make_interval(days => 90)
     ORDER BY c.created_at DESC, c.id DESC
  $q$ INTO v_plan;
  v_root := v_plan->0->'Plan';
  v_ms := (v_plan->0->>'Execution Time')::numeric;
  ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'complaints'), format('listRepeatSpots must not Seq Scan complaints: %s', v_root);
  ASSERT pg_temp.plan_uses_index(v_root, 'complaints'), format('listRepeatSpots must use an index on complaints: %s', v_root);
  ASSERT v_ms < 150, format('listRepeatSpots exceeded 150 ms (%s ms)', v_ms);

  -- 4. qa_complaints (as wardpravah_qa with RLS via qa_set_context)
  BEGIN
    SET LOCAL ROLE wardpravah_qa;
    PERFORM qa_set_context(ARRAY['K/W']::ward_code[], 3000);
    EXECUTE $q$
      EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT * FROM (
        SELECT id, tracking_number, priority_score, repeat_count, duplicate_count
          FROM qa_complaints
         WHERE is_pending
         ORDER BY priority_score DESC
      ) AS _qa LIMIT 100
    $q$ INTO v_plan;
    RESET ROLE;
    v_root := v_plan->0->'Plan';
    v_ms := (v_plan->0->>'Execution Time')::numeric;
    ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'complaints'), format('qa_complaints must not Seq Scan complaints: %s', v_root);
    ASSERT pg_temp.plan_uses_index(v_root, 'complaints'), format('qa_complaints must use an index on complaints: %s', v_root);
    ASSERT v_ms < 150, format('qa_complaints exceeded 150 ms (%s ms)', v_ms);
    RAISE EXCEPTION '__subtx_done' USING ERRCODE = 'P9999';
  EXCEPTION WHEN SQLSTATE 'P9999' THEN
    RESET ROLE;
  END;

  -- 5. sweepOverdueCases
  EXECUTE $q$
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT id, tracking_number, status::text, deadline_at
      FROM complaints
     WHERE status NOT IN ('rejected', 'closed')
       AND deadline_at IS NOT NULL
       AND deadline_at <= now()
       AND overdue_at IS NULL
     ORDER BY deadline_at ASC, id ASC
     LIMIT 100
     FOR UPDATE SKIP LOCKED
  $q$ INTO v_plan;
  v_root := v_plan->0->'Plan';
  v_ms := (v_plan->0->>'Execution Time')::numeric;
  ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'complaints'), format('sweepOverdueCases must not Seq Scan complaints: %s', v_root);
  ASSERT pg_temp.plan_uses_index(v_root, 'complaints', 'complaints_overdue_sweep_id_idx'),
    format('sweepOverdueCases must use complaints_overdue_sweep_id_idx: %s', v_root);
  ASSERT v_ms < 150, format('sweepOverdueCases exceeded 150 ms (%s ms)', v_ms);

  -- 6. createSession expired cleanup: sessions_expires_at_idx + refresh_tokens_session_id_idx
  v_rt_idx_before := pg_stat_get_xact_numscans('refresh_tokens_session_id_idx'::regclass);
  v_rt_seq_before := pg_stat_get_xact_numscans('refresh_tokens'::regclass);

  v_t0 := clock_timestamp();
  EXECUTE $q$
    EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    DELETE FROM sessions WHERE expires_at < now()
  $q$ INTO v_plan;
  v_del_ms := extract(epoch FROM clock_timestamp() - v_t0) * 1000.0;

  v_rt_idx_after := pg_stat_get_xact_numscans('refresh_tokens_session_id_idx'::regclass);
  v_rt_seq_after := pg_stat_get_xact_numscans('refresh_tokens'::regclass);

  v_root := v_plan->0->'Plan';
  v_ms := (v_plan->0->>'Execution Time')::numeric;
  ASSERT NOT pg_temp.plan_has_seq_scan(v_root, 'sessions'), format('session cleanup must not Seq Scan sessions: %s', v_root);
  ASSERT pg_temp.plan_uses_index(v_root, 'sessions', 'sessions_expires_at_idx'),
    format('session cleanup must use sessions_expires_at_idx: %s', v_root);
  ASSERT (v_rt_idx_after - v_rt_idx_before) >= 200,
    format('FK cascade must use refresh_tokens_session_id_idx (delta=%s)', v_rt_idx_after - v_rt_idx_before);
  ASSERT (v_rt_seq_after - v_rt_seq_before) = 0,
    format('FK cascade must not Seq Scan refresh_tokens (delta=%s)', v_rt_seq_after - v_rt_seq_before);
  ASSERT v_ms < 150 AND v_del_ms < 150, format('session cleanup exceeded 150 ms (%s ms)', v_ms);
END $$;

\echo CATEGORY E PASSED

ROLLBACK;
\echo ALL COMPREHENSIVE DB AUDIT TESTS PASSED
