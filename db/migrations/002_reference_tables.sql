-- migrate:up
CREATE TYPE department_code AS ENUM (
  'roads_traffic','ward_maintenance','water_supply','drainage','sewerage_operations','storm_water_drains',
  'environment','solid_waste','encroachment_removal','building_factory','estate','colony_office',
  'pest_control','dog_control','cattle_pound','garden','licence','health','best','adani');
CREATE TYPE designation_code AS ENUM (
  'assistant_commissioner','complaint_officer','administrator','junior_engineer','sub_engineer',
  'environment_engineer','sanitary_inspector','encroachment_inspector','estate_inspector','colony_officer',
  'pest_control_officer','veterinary_officer','cattle_pound_keeper','garden_inspector',
  'licence_inspector','medical_officer');
CREATE TYPE category_code AS ENUM (
  'roads','water','drains','garbage','streetlights','encroachment','health_pests','trees_gardens',
  'toilets','licence_nuisance');
CREATE TYPE completion_proof AS ENUM ('photo','night_photo');
CREATE TYPE complaint_type_code AS ENUM (
  'pothole','road_footpath_repair','speed_breaker_crossing','road_divider','footpath_poles','unrestored_trench','signage','traffic_signal',
  'water_shortage','water_leak','water_contaminated','water_illegal_connection','water_misuse','tank_overflow',
  'drain_blocked','manhole_cover_missing','drain_overflow','storm_drain_cleaning','storm_drain_cover','manhole_sunken','drain_smell','manhole_noisy','nullah_silt','sewer_burst','septic_tank','waterlogging',
  'garbage_not_lifted','debris','street_not_swept','dustbin','dead_animal','vegetation_on_road',
  'light_not_working','dark_stretch_pole',
  'encroachment','unauthorised_construction','unauthorised_alteration','slum_unauthorised_work','ceiling_leakage','residential_used_commercially','structure_on_nullah','monsoon_shed','dangerous_building',
  'mosquitoes_rats','fogging','stray_dogs','stray_cattle','stray_cats','uncovered_water',
  'tree_trimming','cut_branches','park_upkeep','tree_basin','fallen_tree',
  'public_toilet',
  'hawkers','illegal_banners','unauthorised_workshop','unauthorised_food','unlicensed_business');

CREATE TABLE designations (
  code designation_code PRIMARY KEY,
  name_en text NOT NULL,
  name_mr text NOT NULL
);
CREATE TABLE departments (
  code department_code PRIMARY KEY,
  name_en text NOT NULL,
  name_mr text NOT NULL,
  outside_agency boolean NOT NULL DEFAULT false,
  field_designation designation_code REFERENCES designations
);
CREATE TABLE categories (
  code category_code PRIMARY KEY,
  name_en text NOT NULL,
  name_mr text NOT NULL,
  checklist_mr text[] NOT NULL
);
CREATE TABLE complaint_types (
  code complaint_type_code PRIMARY KEY,
  category category_code NOT NULL REFERENCES categories,
  name_en text NOT NULL,
  name_mr text NOT NULL,
  department department_code NOT NULL REFERENCES departments,
  alternate_department department_code REFERENCES departments,
  deadline_hours integer NOT NULL CHECK (deadline_hours > 0),
  completion_proof completion_proof NOT NULL DEFAULT 'photo',
  CHECK (alternate_department <> department)
);
CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);
-- migrate:down
DROP TABLE settings, complaint_types, categories, departments, designations;
DROP TYPE complaint_type_code, completion_proof, category_code, designation_code, department_code;
