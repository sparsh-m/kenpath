-- migrate:up
-- The database holds English only. Marathi is a translation kept with the app (web/messages).
ALTER TABLE categories ADD COLUMN checklist text[];
UPDATE categories c SET checklist = v.items FROM (VALUES
  ('roads', ARRAY['Record the location and measurements', 'Check whether it is a danger to traffic', 'Check for recent digging']),
  ('water', ARRAY['Record the number of affected households', 'Check for leaks or low pressure', 'Check whether a water sample is needed']),
  ('drains', ARRAY['Record where the blockage is', 'Check the condition of the cover', 'Check whether it is a danger to pedestrians']),
  ('garbage', ARRAY['Record the approximate amount of garbage', 'Check whether a vehicle is needed']),
  ('streetlights', ARRAY['Record the pole number', 'Identify the electricity supplier', 'Record the supplier''s reference number']),
  ('encroachment', ARRAY['Check the ownership and location', 'Check the permission documents', 'Check whether there is any danger']),
  ('health_pests', ARRAY['Record the affected area', 'Check for stagnant water']),
  ('trees_gardens', ARRAY['Record the condition of the tree', 'Check whether power lines are nearby']),
  ('toilets', ARRAY['Check water and electricity', 'Check cleanliness and repairs']),
  ('licence_nuisance', ARRAY['Check the licence number', 'Record the details of the business operator'])
) v(code, items) WHERE c.code = v.code::category_code;
ALTER TABLE categories ALTER COLUMN checklist SET NOT NULL, DROP COLUMN checklist_mr;
ALTER TABLE wards DROP COLUMN name_mr;
ALTER TABLE wards RENAME COLUMN name_en TO name;
ALTER TABLE designations DROP COLUMN name_mr;
ALTER TABLE designations RENAME COLUMN name_en TO name;
ALTER TABLE departments DROP COLUMN name_mr;
ALTER TABLE departments RENAME COLUMN name_en TO name;
ALTER TABLE categories DROP COLUMN name_mr;
ALTER TABLE categories RENAME COLUMN name_en TO name;
ALTER TABLE complaint_types DROP COLUMN name_mr;
ALTER TABLE complaint_types RENAME COLUMN name_en TO name;

-- migrate:down
-- Restores the columns, not the Marathi text.
ALTER TABLE categories ADD COLUMN checklist_mr text[];
ALTER TABLE categories DROP COLUMN checklist;
ALTER TABLE wards RENAME COLUMN name TO name_en;
ALTER TABLE wards ADD COLUMN name_mr text;
ALTER TABLE designations RENAME COLUMN name TO name_en;
ALTER TABLE designations ADD COLUMN name_mr text;
ALTER TABLE departments RENAME COLUMN name TO name_en;
ALTER TABLE departments ADD COLUMN name_mr text;
ALTER TABLE categories RENAME COLUMN name TO name_en;
ALTER TABLE categories ADD COLUMN name_mr text;
ALTER TABLE complaint_types RENAME COLUMN name TO name_en;
ALTER TABLE complaint_types ADD COLUMN name_mr text;
