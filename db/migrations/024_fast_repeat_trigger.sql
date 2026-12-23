-- migrate:up
-- D107: O(N) incremental repeat_count maintenance on INSERT/DELETE instead of O(N^2) per-neighbor recompute.
CREATE OR REPLACE FUNCTION sync_complaint_repeat_counts()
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
    IF NEW.status = 'rejected' THEN
      UPDATE complaints
         SET repeat_count = case_spot_repeat_count(NEW.id, NEW.ward, NEW.location, NEW.created_at)
       WHERE id = NEW.id;
      RETURN NULL;
    END IF;

    -- Serialize concurrent active inserts per ward so READ COMMITTED snapshots never miss a newly committed neighbor.
    PERFORM pg_advisory_xact_lock(hashtext('repeat_count:' || NEW.ward::text));

    WITH neighbors AS MATERIALIZED (
      SELECT c2.id, c2.status
        FROM complaints c2
       WHERE c2.id <> NEW.id
         AND c2.ward = NEW.ward
         AND c2.created_at >= NEW.created_at - interval '90 days'
         AND c2.created_at <= NEW.created_at + interval '90 days'
         AND ST_DWithin(c2.location::geography, NEW.location::geography, 50)
       ORDER BY c2.id ASC
       FOR NO KEY UPDATE
    ),
    inc AS (
      UPDATE complaints c2
         SET repeat_count = c2.repeat_count + 1
        FROM neighbors n
       WHERE c2.id = n.id
      RETURNING n.status
    )
    UPDATE complaints
       SET repeat_count = coalesce((SELECT count(*)::integer FROM inc WHERE status <> 'rejected'), 0)
     WHERE id = NEW.id;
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
         SET repeat_count = GREATEST(0, c2.repeat_count - 1)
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

-- migrate:down
CREATE OR REPLACE FUNCTION sync_complaint_repeat_counts()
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
