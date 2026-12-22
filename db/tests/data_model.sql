\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE r record;
BEGIN
  ASSERT (SELECT count(*) FROM wards WHERE boundary IS NOT NULL AND ST_IsValid(boundary)) = 26, '26 valid ward shapes';
  ASSERT (SELECT count(*) FROM wards a JOIN wards b ON a.code < b.code AND ST_Intersects(a.boundary,b.boundary)
          WHERE ST_Area(ST_Intersection(a.boundary,b.boundary)::geography) > 50000) = 0, 'wards do not overlap';
  FOR r IN SELECT * FROM (VALUES ('A',72.8147,18.9067),('G/N',72.8383,19.0269),('H/W',72.8300,19.0600),
      ('K/W',72.8270,19.1360),('K/N',72.8830,19.1190),('K/E',72.8550,19.1000),('P/E',72.8640,19.1760),('P/N',72.8400,19.1870)) p(ward,x,y) LOOP
    ASSERT (SELECT code::text FROM wards WHERE ST_Contains(boundary, ST_SetSRID(ST_Point(r.x,r.y),4326))) = r.ward, 'point in ' || r.ward;
  END LOOP;
  ASSERT (SELECT count(*) FROM complaint_types) = 60, '60 types';
  ASSERT (SELECT count(*) FROM complaint_types) = cardinality(enum_range(NULL::complaint_type_code)), 'every type enum has a row';
  ASSERT (SELECT count(*) FROM departments) = cardinality(enum_range(NULL::department_code)), 'every department has a row';
  ASSERT (SELECT count(*) FROM designations) = cardinality(enum_range(NULL::designation_code)), 'every designation has a row';
  ASSERT (SELECT count(*) FROM complaint_types WHERE alternate_department IS NOT NULL) = 10, 'ten two-department types';
  ASSERT NOT EXISTS (SELECT 1 FROM complaint_types t JOIN departments d ON d.code=t.department WHERE d.outside_agency), 'no type defaults to an agency';
  ASSERT NOT EXISTS (SELECT 1 FROM departments d WHERE NOT outside_agency AND NOT EXISTS
          (SELECT 1 FROM users u JOIN user_wards w ON w.user_id=u.id WHERE u.department=d.code AND w.ward='K/W')), 'each department has an officer in K/W';
  ASSERT (SELECT password_hash = crypt('Demo@12345', password_hash) FROM users WHERE staff_id='ADM001'), 'password verifies';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND column_name LIKE '%\_mr'), 'database is English only';
  ASSERT NOT EXISTS (SELECT 1 FROM categories WHERE cardinality(checklist) = 0 OR array_to_string(checklist,'') ~ '[\u0900-\u097F]'), 'checklists in English';
  ASSERT (SELECT count(*) FROM complaints) = 16, 'demo complaints seeded once';
  ASSERT NOT EXISTS (SELECT 1 FROM complaints c JOIN wards w ON w.code = c.ward WHERE NOT ST_Intersects(w.boundary, c.location)), 'each complaint lies in its ward';
  ASSERT (SELECT count(*) FROM rules) = 41, '41 rules';
  ASSERT NOT EXISTS (SELECT 1 FROM rules x WHERE NOT EXISTS (SELECT 1 FROM rule_complaint_types t WHERE t.rule=x.key)), 'every rule applies to some type';
  ASSERT NOT EXISTS (SELECT 1 FROM rules WHERE checked OR length(text) < 100), 'unchecked and not empty';
  ASSERT (SELECT regexp_replace(text,'\s+',' ','g') FROM rules WHERE key='mmc:313A') LIKE '%shall hawk or expose for sale%', 'hawking text';
  ASSERT (SELECT regexp_replace(text,'\s+',' ','g') FROM rules WHERE key='mrtp:52') LIKE '%without permission required under this Act%', 'MRTP text';
  BEGIN
    INSERT INTO users (role, staff_id) VALUES ('citizen','X');
    RAISE EXCEPTION 'bad citizen row accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
\echo ALL TESTS PASSED
