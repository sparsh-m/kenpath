-- migrate:up
-- D91: Lock down pg_catalog.set_config and enforce ward-context immutability mid-query for wardpravah_qa.
REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM PUBLIC, wardpravah_qa;

ALTER ROLE wardpravah_qa SET default_transaction_read_only = on;
ALTER ROLE wardpravah_qa SET statement_timeout = '3000ms';

CREATE OR REPLACE FUNCTION qa_set_context(p_wards ward_code[], p_timeout_ms integer DEFAULT 3000)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_timeout integer;
BEGIN
  IF coalesce(pg_catalog.current_setting('app.qa_locked', true), '') = '1' THEN
    RAISE EXCEPTION 'QA context is already locked for this transaction';
  END IF;
  IF p_wards IS NULL OR coalesce(array_length(p_wards, 1), 0) = 0 THEN
    RAISE EXCEPTION 'QA context requires at least one ward';
  END IF;
  v_timeout := greatest(500, least(10000, coalesce(p_timeout_ms, 3000)));
  PERFORM pg_catalog.set_config('app.allowed_wards', array_to_string(p_wards, ','), true);
  PERFORM pg_catalog.set_config('statement_timeout', v_timeout::text, true);
  PERFORM pg_catalog.set_config('app.qa_locked', '1', true);
END;
$$;

REVOKE ALL ON FUNCTION qa_set_context(ward_code[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION qa_set_context(ward_code[], integer) TO wardpravah_qa;

-- Restrict audit chain integrity function to auditor only.
REVOKE ALL ON FUNCTION audit_first_broken() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_first_broken() TO auditor;

-- Allow wardpravah_app to clear stale AI-suggested rules on type reclassification.
GRANT DELETE ON complaint_rules TO wardpravah_app;

-- migrate:down
REVOKE DELETE ON complaint_rules FROM wardpravah_app;

REVOKE EXECUTE ON FUNCTION audit_first_broken() FROM auditor;
GRANT EXECUTE ON FUNCTION audit_first_broken() TO PUBLIC;

REVOKE EXECUTE ON FUNCTION qa_set_context(ward_code[], integer) FROM wardpravah_qa;
DROP FUNCTION qa_set_context(ward_code[], integer);

ALTER ROLE wardpravah_qa RESET statement_timeout;
ALTER ROLE wardpravah_qa RESET default_transaction_read_only;

GRANT EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) TO PUBLIC;
