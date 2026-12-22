-- migrate:up
CREATE TYPE user_role AS ENUM ('citizen','complaint_officer','field_officer','ward_officer','administrator');
CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role user_role NOT NULL,
  name text,
  whatsapp_number text UNIQUE CHECK (whatsapp_number ~ '^\+[1-9][0-9]{7,14}$'),
  staff_id text UNIQUE,
  password_hash text,
  designation designation_code REFERENCES designations,
  department department_code REFERENCES departments,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT citizen_signs_in_by_whatsapp CHECK (role <> 'citizen' OR
    (whatsapp_number IS NOT NULL AND staff_id IS NULL AND password_hash IS NULL AND designation IS NULL AND department IS NULL)),
  CONSTRAINT staff_signs_in_by_password CHECK (role = 'citizen' OR
    (name IS NOT NULL AND staff_id IS NOT NULL AND password_hash IS NOT NULL AND designation IS NOT NULL)),
  CONSTRAINT field_officer_has_department CHECK (role <> 'field_officer' OR department IS NOT NULL)
);
CREATE TABLE user_wards (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  ward ward_code NOT NULL REFERENCES wards,
  PRIMARY KEY (user_id, ward)
);
-- migrate:down
DROP TABLE user_wards, users;
DROP TYPE user_role;
