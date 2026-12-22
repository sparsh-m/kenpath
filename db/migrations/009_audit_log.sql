-- migrate:up
CREATE TYPE audit_action AS ENUM (
  'signed_in','signed_out','wrong_password','sign_in_refused','account_blocked','token_reused',
  'password_changed','password_reset','account_created','account_activated','account_deactivated');

-- Who did what and when. Rows can be added but never changed. Later steps add case actions.
CREATE TABLE audit_log (
  id bigint PRIMARY KEY,               -- 1, 2, 3 ... with no gaps, set by the trigger
  at timestamptz NOT NULL,
  actor_id bigint,                     -- no foreign key: the entry stands on its own
  actor text NOT NULL,                 -- staff ID, 'server' or 'unknown'
  action audit_action NOT NULL,
  target text,
  old_value jsonb,
  new_value jsonb,
  address text,
  db_user text NOT NULL,
  previous_checksum bytea NOT NULL,
  checksum bytea NOT NULL
);

CREATE FUNCTION audit_checksum(e audit_log) RETURNS bytea LANGUAGE sql STABLE AS $$
  SELECT sha256(convert_to(jsonb_build_array(
    encode(e.previous_checksum, 'hex'), e.id, extract(epoch FROM e.at)::text, e.actor_id, e.actor,
    e.action, e.target, e.old_value, e.new_value, e.address, e.db_user)::text, 'UTF8'))
$$;

CREATE FUNCTION audit_chain() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE last audit_log;
BEGIN
  -- One writer at a time, so that two entries cannot follow the same one.
  PERFORM pg_advisory_xact_lock(hashtext('audit_log'));
  SELECT * INTO last FROM audit_log ORDER BY id DESC LIMIT 1;
  NEW.id := coalesce(last.id, 0) + 1;
  NEW.at := clock_timestamp();
  NEW.db_user := session_user;
  NEW.previous_checksum := coalesce(last.checksum, '\x'::bytea);
  NEW.checksum := audit_checksum(NEW);
  RETURN NEW;
END $$;
CREATE TRIGGER audit_chain BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_chain();

CREATE FUNCTION audit_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the audit log cannot be changed' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_refuse();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_refuse();

-- The first entry that does not fit the chain, or NULL if all do.
CREATE FUNCTION audit_first_broken() RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE e audit_log; expected bigint := 1; previous bytea := '\x';
BEGIN
  FOR e IN SELECT * FROM audit_log ORDER BY id LOOP
    IF e.id <> expected OR e.previous_checksum <> previous OR e.checksum <> audit_checksum(e) THEN
      RETURN e.id;
    END IF;
    expected := expected + 1;
    previous := e.checksum;
  END LOOP;
  RETURN NULL;
END $$;

-- Database users. They get their passwords and the right to log in from db/set_passwords.sql.
-- A later migration that adds a table must grant wardpravah_app what it needs.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wardpravah_app') THEN CREATE ROLE wardpravah_app; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auditor') THEN CREATE ROLE auditor; END IF;
END $$;
GRANT SELECT ON wards, designations, departments, categories, complaint_types, settings,
  rule_documents, rules, rule_complaint_types TO wardpravah_app;
GRANT SELECT, INSERT, UPDATE ON users TO wardpravah_app;
GRANT SELECT, INSERT ON user_wards TO wardpravah_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, refresh_tokens, sign_in_failures TO wardpravah_app;
GRANT INSERT ON audit_log TO wardpravah_app;
GRANT SELECT ON audit_log TO auditor;

-- migrate:down
DROP FUNCTION audit_checksum(audit_log);
DROP TABLE audit_log;
DROP FUNCTION audit_chain(), audit_refuse(), audit_first_broken();
DROP TYPE audit_action;
DROP OWNED BY wardpravah_app, auditor;
DROP ROLE wardpravah_app, auditor;
