-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'priority_overridden';

ALTER TABLE complaints
  ADD COLUMN description_en text CHECK (length(description_en) <= 2000),
  ADD COLUMN translation_model text,
  ADD COLUMN priority_override severity,
  ADD COLUMN priority_override_reason text CHECK (length(priority_override_reason) <= 500),
  ADD COLUMN priority_override_by bigint REFERENCES users,
  ADD COLUMN priority_override_at timestamptz;

CREATE INDEX complaints_ward_created_idx ON complaints (ward, created_at);

-- Counts non-rejected complaints in the same ward within 50m over a 90-day window around `created` (AI15, D61).
CREATE FUNCTION case_spot_repeat_count(cid bigint, ward_in ward_code, loc geometry, created timestamptz)
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT count(*)::integer
    FROM complaints c2
   WHERE c2.id <> cid
     AND c2.ward = ward_in
     AND c2.status <> 'rejected'
     AND c2.created_at >= created - interval '90 days'
     AND c2.created_at <= created + interval '90 days'
     AND ST_DWithin(c2.location::geography, loc::geography, 50)
$$;

-- Counts distinct non-rejected linked duplicate candidates in either direction (AI3, AI15, D61).
CREATE FUNCTION case_duplicate_count(cid bigint)
RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT count(DISTINCT other_id)::integer
    FROM (
      SELECT cdc.candidate_id AS other_id
        FROM complaint_duplicate_candidates cdc
        JOIN complaints c2 ON c2.id = cdc.candidate_id
       WHERE cdc.complaint_id = cid AND c2.status <> 'rejected'
      UNION
      SELECT cdc.complaint_id AS other_id
        FROM complaint_duplicate_candidates cdc
        JOIN complaints c2 ON c2.id = cdc.complaint_id
       WHERE cdc.candidate_id = cid AND c2.status <> 'rejected'
    ) d
$$;

-- Combined priority score in [0, 1]: 0.75 * risk + bounded DB facts <= 0.25 (time <= 0.15, repeats <= 0.05, duplicates <= 0.05) (AI15, D60).
CREATE FUNCTION case_priority_score(
  urg real,
  p_override severity,
  s complaint_status,
  deadline timestamptz,
  dl_hours integer,
  repeat_cnt integer,
  dup_cnt integer
) RETURNS real LANGUAGE sql STABLE AS $$
  WITH base AS (
    SELECT CASE p_override
             WHEN 'high' THEN 1.0
             WHEN 'medium' THEN 0.5
             WHEN 'low' THEN 0.0
             ELSE coalesce(urg, 0.0)
           END AS risk,
           case_time_left_seconds(s, deadline) AS left_sec,
           greatest(coalesce(dl_hours, 48) * 3600.0, 3600.0) AS total_sec
  )
  SELECT (
    0.75 * risk
    + CASE
        WHEN s IN ('rejected', 'closed') OR deadline IS NULL OR left_sec IS NULL THEN 0.0
        WHEN left_sec <= 0 THEN 0.15
        ELSE 0.15 * (1.0 - least(1.0, greatest(0.0, left_sec / total_sec)))
      END
    + 0.05 * least(1.0, greatest(0, coalesce(repeat_cnt, 0)) / 5.0)
    + 0.05 * least(1.0, greatest(0, coalesce(dup_cnt, 0)) / 3.0)
  )::real
  FROM base
$$;

GRANT EXECUTE ON FUNCTION case_spot_repeat_count(bigint, ward_code, geometry, timestamptz) TO wardpravah_app;
GRANT EXECUTE ON FUNCTION case_duplicate_count(bigint) TO wardpravah_app;
GRANT EXECUTE ON FUNCTION case_priority_score(real, severity, complaint_status, timestamptz, integer, integer, integer) TO wardpravah_app;

-- migrate:down
REVOKE EXECUTE ON FUNCTION case_priority_score(real, severity, complaint_status, timestamptz, integer, integer, integer) FROM wardpravah_app;
REVOKE EXECUTE ON FUNCTION case_duplicate_count(bigint) FROM wardpravah_app;
REVOKE EXECUTE ON FUNCTION case_spot_repeat_count(bigint, ward_code, geometry, timestamptz) FROM wardpravah_app;
DROP FUNCTION case_priority_score(real, severity, complaint_status, timestamptz, integer, integer, integer);
DROP FUNCTION case_duplicate_count(bigint);
DROP FUNCTION case_spot_repeat_count(bigint, ward_code, geometry, timestamptz);
DROP INDEX complaints_ward_created_idx;
ALTER TABLE complaints
  DROP COLUMN priority_override_at,
  DROP COLUMN priority_override_by,
  DROP COLUMN priority_override_reason,
  DROP COLUMN priority_override,
  DROP COLUMN translation_model,
  DROP COLUMN description_en;
-- PostgreSQL cannot remove the added audit_action value.
