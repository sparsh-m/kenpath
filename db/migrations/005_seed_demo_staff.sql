-- Invented staff for local demonstration, in K/W and G/N. Password for all: Demo@12345
-- migrate:up
INSERT INTO users (role,name,staff_id,password_hash,designation,department)
SELECT v.role::user_role, v.name, v.staff_id, crypt('Demo@12345', gen_salt('bf',12)), v.d::designation_code, NULL
FROM (VALUES
  ('administrator','Demo Administrator','ADM001','administrator'),
  ('complaint_officer','Demo Complaint Officer','CO001','complaint_officer'),
  ('ward_officer','Demo Ward Officer K/W','WO001','assistant_commissioner'),
  ('ward_officer','Demo Ward Officer G/N','WO002','assistant_commissioner')) v(role,name,staff_id,d);
INSERT INTO users (role,name,staff_id,password_hash,designation,department)
SELECT 'field_officer', 'Demo ' || name_en || ' officer',
       'FO' || lpad((row_number() OVER (ORDER BY code))::text, 3, '0'),
       crypt('Demo@12345', gen_salt('bf',12)), field_designation, code
FROM departments WHERE NOT outside_agency;
INSERT INTO user_wards SELECT id, w::ward_code FROM users CROSS JOIN (VALUES ('K/W'),('G/N')) x(w)
 WHERE role IN ('complaint_officer','field_officer');
INSERT INTO user_wards SELECT id, CASE staff_id WHEN 'WO001' THEN 'K/W' ELSE 'G/N' END::ward_code FROM users WHERE role='ward_officer';
-- migrate:down
DELETE FROM users;
