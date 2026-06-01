-- Smart Factory Platform - D1 Database Schema
-- HACCP & GHP Compliant Data Structure

-- Drop existing tables if needed (for fresh migrations)
-- DROP TABLE IF EXISTS audit_finding CASCADE;
-- DROP TABLE IF EXISTS audit_master CASCADE;
-- DROP TABLE IF EXISTS complaint_log CASCADE;
-- DROP TABLE IF EXISTS sanitation_record CASCADE;
-- DROP TABLE IF EXISTS cleaning_schedule CASCADE;
-- DROP TABLE IF EXISTS maintenance_log CASCADE;
-- DROP TABLE IF EXISTS machine_master CASCADE;
-- DROP TABLE IF EXISTS product_allergen CASCADE;
-- DROP TABLE IF EXISTS allergen_master CASCADE;
-- DROP TABLE IF EXISTS traceability_log CASCADE;
-- DROP TABLE IF EXISTS ccp_master CASCADE;
-- DROP TABLE IF EXISTS inspection_record CASCADE;
-- DROP TABLE IF EXISTS production_batch CASCADE;
-- DROP TABLE IF EXISTS process_parameter_map CASCADE;
-- DROP TABLE IF EXISTS parameter_master CASCADE;
-- DROP TABLE IF EXISTS tool_master CASCADE;
-- DROP TABLE IF EXISTS process_master CASCADE;
-- DROP TABLE IF EXISTS chemical_master CASCADE;
-- DROP TABLE IF EXISTS packaging_master CASCADE;
-- DROP TABLE IF EXISTS ingredient_master CASCADE;
-- DROP TABLE IF EXISTS raw_material_master CASCADE;
-- DROP TABLE IF EXISTS supplier_master CASCADE;

-- ============================================
-- MASTER DATA TABLES
-- ============================================

-- Supplier Master
CREATE TABLE IF NOT EXISTS supplier_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id TEXT UNIQUE NOT NULL,
  supplier_name TEXT NOT NULL,
  location TEXT NOT NULL,
  contact_person TEXT,
  email TEXT,
  phone TEXT,
  approval_status TEXT CHECK(approval_status IN ('Approved', 'Conditional', 'Rejected')),
  last_audit_date DATETIME,
  certification_status TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Raw Material Master
CREATE TABLE IF NOT EXISTS raw_material_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id TEXT UNIQUE NOT NULL,
  material_name TEXT NOT NULL,
  supplier_id INTEGER NOT NULL,
  material_type TEXT NOT NULL,
  unit TEXT NOT NULL,
  specification TEXT,
  shelf_life INTEGER,
  storage_condition TEXT,
  hazard_analysis TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (supplier_id) REFERENCES supplier_master(id)
);

-- Ingredient Master
CREATE TABLE IF NOT EXISTS ingredient_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ingredient_id TEXT UNIQUE NOT NULL,
  ingredient_name TEXT NOT NULL,
  supplier_id INTEGER NOT NULL,
  percentage DECIMAL(5,2),
  function TEXT,
  allergen_info TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (supplier_id) REFERENCES supplier_master(id)
);

-- Packaging Master
CREATE TABLE IF NOT EXISTS packaging_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  packaging_id TEXT UNIQUE NOT NULL,
  packaging_type TEXT NOT NULL,
  material TEXT NOT NULL,
  supplier_id INTEGER NOT NULL,
  weight DECIMAL(10,2),
  unit TEXT,
  spec TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (supplier_id) REFERENCES supplier_master(id)
);

-- Chemical Master
CREATE TABLE IF NOT EXISTS chemical_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chemical_id TEXT UNIQUE NOT NULL,
  chemical_name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  concentration DECIMAL(5,2),
  unit TEXT,
  safety_data_sheet_link TEXT,
  handler_requirement TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Finished Goods Master
CREATE TABLE IF NOT EXISTS finished_goods_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT UNIQUE NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT UNIQUE NOT NULL,
  shelf_life INTEGER,
  storage_temp_min DECIMAL(5,2),
  storage_temp_max DECIMAL(5,2),
  specification TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- PROCESS & PARAMETER TABLES
-- ============================================

-- Process Master
CREATE TABLE IF NOT EXISTS process_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  process_id TEXT UNIQUE NOT NULL,
  process_name TEXT NOT NULL,
  sequence INTEGER,
  description TEXT,
  hazard_analysis TEXT,
  control_measures TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Parameter Master
CREATE TABLE IF NOT EXISTS parameter_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parameter_id TEXT UNIQUE NOT NULL,
  parameter_name TEXT NOT NULL,
  process_id INTEGER NOT NULL,
  unit TEXT NOT NULL,
  measurement_method TEXT,
  frequency TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (process_id) REFERENCES process_master(id)
);

-- Process Parameter Map
CREATE TABLE IF NOT EXISTS process_parameter_map (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  process_id INTEGER NOT NULL,
  parameter_id INTEGER NOT NULL,
  lower_limit DECIMAL(10,2),
  upper_limit DECIMAL(10,2),
  critical BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (process_id) REFERENCES process_master(id),
  FOREIGN KEY (parameter_id) REFERENCES parameter_master(id)
);

-- Equipment/Tool Master
CREATE TABLE IF NOT EXISTS tool_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_id TEXT UNIQUE NOT NULL,
  tool_name TEXT NOT NULL,
  tool_type TEXT NOT NULL,
  process_id INTEGER,
  calibration_required BOOLEAN DEFAULT 1,
  last_calibrated DATETIME,
  next_calibration DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (process_id) REFERENCES process_master(id)
);

-- CCP Master (Critical Control Points)
CREATE TABLE IF NOT EXISTS ccp_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ccp_number INTEGER UNIQUE NOT NULL,
  process_id INTEGER NOT NULL,
  parameter_id INTEGER NOT NULL,
  lower_limit DECIMAL(10,2) NOT NULL,
  upper_limit DECIMAL(10,2) NOT NULL,
  unit TEXT NOT NULL,
  critical_control_point TEXT NOT NULL,
  monitoring_method TEXT,
  monitoring_frequency TEXT,
  corrective_action TEXT,
  verification_method TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (process_id) REFERENCES process_master(id),
  FOREIGN KEY (parameter_id) REFERENCES parameter_master(id)
);

-- ============================================
-- PRODUCTION & QUALITY TABLES
-- ============================================

-- Production Batch
CREATE TABLE IF NOT EXISTS production_batch (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT UNIQUE NOT NULL,
  raw_material_id INTEGER NOT NULL,
  process_id INTEGER NOT NULL,
  batch_date DATETIME NOT NULL,
  quantity DECIMAL(10,2) NOT NULL,
  unit TEXT NOT NULL,
  status TEXT CHECK(status IN ('Pending', 'In Progress', 'Completed', 'Failed', 'On Hold')) DEFAULT 'Pending',
  created_by TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (raw_material_id) REFERENCES raw_material_master(id),
  FOREIGN KEY (process_id) REFERENCES process_master(id)
);

-- Inspection Record
CREATE TABLE IF NOT EXISTS inspection_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL,
  process_id INTEGER NOT NULL,
  parameter_id INTEGER NOT NULL,
  result_value DECIMAL(10,2) NOT NULL,
  lower_limit DECIMAL(10,2),
  upper_limit DECIMAL(10,2),
  unit TEXT,
  status TEXT CHECK(status IN ('Pass', 'Fail', 'Hold')) DEFAULT 'Pass',
  inspector_id TEXT,
  notes TEXT,
  inspection_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (batch_id) REFERENCES production_batch(id),
  FOREIGN KEY (process_id) REFERENCES process_master(id),
  FOREIGN KEY (parameter_id) REFERENCES parameter_master(id)
);

-- Traceability Log
CREATE TABLE IF NOT EXISTS traceability_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL,
  supplier_id INTEGER,
  raw_material_id INTEGER,
  process_id INTEGER,
  finished_goods_id INTEGER,
  event_type TEXT NOT NULL,
  event_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  details TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (batch_id) REFERENCES production_batch(id),
  FOREIGN KEY (supplier_id) REFERENCES supplier_master(id),
  FOREIGN KEY (raw_material_id) REFERENCES raw_material_master(id),
  FOREIGN KEY (process_id) REFERENCES process_master(id),
  FOREIGN KEY (finished_goods_id) REFERENCES finished_goods_master(id)
);

-- ============================================
-- MACHINE & MAINTENANCE TABLES
-- ============================================

-- Machine Master
CREATE TABLE IF NOT EXISTS machine_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id TEXT UNIQUE NOT NULL,
  machine_name TEXT NOT NULL,
  process_id INTEGER NOT NULL,
  manufacturer TEXT,
  model TEXT,
  serial_number TEXT,
  install_date DATETIME,
  status TEXT CHECK(status IN ('Active', 'Idle', 'Maintenance', 'Down')) DEFAULT 'Active',
  last_maintenance DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (process_id) REFERENCES process_master(id)
);

-- Maintenance Log
CREATE TABLE IF NOT EXISTS maintenance_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER NOT NULL,
  maintenance_type TEXT CHECK(maintenance_type IN ('Preventive', 'Corrective', 'Breakdown')) NOT NULL,
  maintenance_date DATETIME NOT NULL,
  performed_by TEXT,
  next_date DATETIME,
  status TEXT CHECK(status IN ('Completed', 'In Progress', 'Scheduled')) DEFAULT 'Scheduled',
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (machine_id) REFERENCES machine_master(id)
);

-- ============================================
-- CLEANING & SANITATION TABLES
-- ============================================

-- Cleaning Schedule
CREATE TABLE IF NOT EXISTS cleaning_schedule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER NOT NULL,
  cleaning_frequency TEXT NOT NULL,
  last_cleaned DATETIME,
  next_scheduled DATETIME,
  status TEXT CHECK(status IN ('Pending', 'Completed', 'Overdue')) DEFAULT 'Pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (machine_id) REFERENCES machine_master(id)
);

-- Sanitation Record
CREATE TABLE IF NOT EXISTS sanitation_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cleaning_schedule_id INTEGER NOT NULL,
  cleaned_date DATETIME NOT NULL,
  cleaned_by TEXT NOT NULL,
  cleaning_agent TEXT,
  verification_result TEXT CHECK(verification_result IN ('Pass', 'Fail')),
  remarks TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (cleaning_schedule_id) REFERENCES cleaning_schedule(id)
);

-- ============================================
-- ALLERGEN MANAGEMENT
-- ============================================

-- Allergen Master
CREATE TABLE IF NOT EXISTS allergen_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  allergen_id TEXT UNIQUE NOT NULL,
  allergen_name TEXT NOT NULL,
  severity TEXT CHECK(severity IN ('Critical', 'Major', 'Minor')),
  description TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Product Allergen Map
CREATE TABLE IF NOT EXISTS product_allergen (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  allergen_id INTEGER NOT NULL,
  present BOOLEAN DEFAULT 0,
  may_contain BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES finished_goods_master(id),
  FOREIGN KEY (allergen_id) REFERENCES allergen_master(id),
  UNIQUE(product_id, allergen_id)
);

-- ============================================
-- COMPLAINT & AUDIT TABLES
-- ============================================

-- Complaint Log
CREATE TABLE IF NOT EXISTS complaint_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id TEXT UNIQUE NOT NULL,
  batch_id INTEGER,
  complaint_date DATETIME NOT NULL,
  complaint_type TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT CHECK(severity IN ('Critical', 'Major', 'Minor')),
  reported_by TEXT,
  status TEXT CHECK(status IN ('Open', 'Investigating', 'Root Cause', 'Corrective Action', 'Resolved')) DEFAULT 'Open',
  root_cause TEXT,
  corrective_action TEXT,
  resolution_date DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (batch_id) REFERENCES production_batch(id)
);

-- Audit Master
CREATE TABLE IF NOT EXISTS audit_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id TEXT UNIQUE NOT NULL,
  audit_date DATETIME NOT NULL,
  audit_type TEXT CHECK(audit_type IN ('Internal', 'External', 'Regulatory')),
  auditor_name TEXT,
  status TEXT CHECK(status IN ('Planned', 'In Progress', 'Completed')) DEFAULT 'Planned',
  scope TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Audit Finding
CREATE TABLE IF NOT EXISTS audit_finding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id INTEGER NOT NULL,
  finding_id TEXT UNIQUE NOT NULL,
  finding_description TEXT NOT NULL,
  severity TEXT CHECK(severity IN ('Critical', 'Major', 'Minor')),
  corrective_action TEXT,
  target_date DATETIME,
  status TEXT CHECK(status IN ('Open', 'In Progress', 'Closed')) DEFAULT 'Open',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (audit_id) REFERENCES audit_master(id)
);

-- ============================================
-- VIEWS FOR ANALYTICS
-- ============================================

CREATE VIEW IF NOT EXISTS v_process_parameter AS
SELECT 
  p.process_id,
  p.process_name,
  pm.parameter_id,
  pm.parameter_name,
  ppm.lower_limit,
  ppm.upper_limit,
  ppm.critical
FROM process_master p
JOIN parameter_master pm ON p.id = pm.process_id
LEFT JOIN process_parameter_map ppm ON p.id = ppm.process_id AND pm.id = ppm.parameter_id;

CREATE VIEW IF NOT EXISTS v_batch_inspection AS
SELECT 
  pb.batch_id,
  pb.status,
  COUNT(ir.id) as total_inspections,
  SUM(CASE WHEN ir.status = 'Pass' THEN 1 ELSE 0 END) as passed,
  SUM(CASE WHEN ir.status = 'Fail' THEN 1 ELSE 0 END) as failed,
  ROUND(100.0 * SUM(CASE WHEN ir.status = 'Pass' THEN 1 ELSE 0 END) / COUNT(ir.id), 2) as pass_rate
FROM production_batch pb
LEFT JOIN inspection_record ir ON pb.id = ir.batch_id
GROUP BY pb.id;

CREATE VIEW IF NOT EXISTS v_traceability AS
SELECT 
  pb.batch_id,
  pb.quantity,
  pb.unit,
  sm.supplier_name,
  rmm.material_name,
  pm.process_name,
  ir.result_value,
  ir.status as inspection_status,
  pb.created_at as batch_date
FROM production_batch pb
LEFT JOIN raw_material_master rmm ON pb.raw_material_id = rmm.id
LEFT JOIN supplier_master sm ON rmm.supplier_id = sm.id
LEFT JOIN process_master pm ON pb.process_id = pm.id
LEFT JOIN inspection_record ir ON pb.id = ir.batch_id;

CREATE VIEW IF NOT EXISTS v_ccp_monitoring AS
SELECT 
  c.ccp_number,
  c.critical_control_point,
  c.parameter_id,
  pm.parameter_name,
  pm.unit,
  c.lower_limit,
  c.upper_limit,
  ir.result_value,
  ir.inspection_date,
  CASE 
    WHEN ir.result_value >= c.lower_limit AND ir.result_value <= c.upper_limit THEN 'Within Limit'
    ELSE 'Deviation'
  END as status
FROM ccp_master c
JOIN parameter_master pm ON c.parameter_id = pm.id
LEFT JOIN inspection_record ir ON pm.id = ir.parameter_id
ORDER BY ir.inspection_date DESC;

-- ============================================
-- INDEXES FOR PERFORMANCE
-- ============================================

CREATE INDEX IF NOT EXISTS idx_production_batch_batch_id ON production_batch(batch_id);
CREATE INDEX IF NOT EXISTS idx_production_batch_status ON production_batch(status);
CREATE INDEX IF NOT EXISTS idx_inspection_batch_id ON inspection_record(batch_id);
CREATE INDEX IF NOT EXISTS idx_inspection_date ON inspection_record(inspection_date);
CREATE INDEX IF NOT EXISTS idx_complaint_batch_id ON complaint_log(batch_id);
CREATE INDEX IF NOT EXISTS idx_complaint_status ON complaint_log(status);
CREATE INDEX IF NOT EXISTS idx_traceability_batch_id ON traceability_log(batch_id);
CREATE INDEX IF NOT EXISTS idx_machine_process_id ON machine_master(process_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_machine_id ON maintenance_log(machine_id);
CREATE INDEX IF NOT EXISTS idx_audit_finding_audit_id ON audit_finding(audit_id);

-- ============================================
-- SAMPLE DATA (Optional - for development)
-- ============================================

INSERT INTO supplier_master (supplier_id, supplier_name, location, contact_person, approval_status) 
VALUES ('SUP-001', 'Premium Meat Supplier Ltd', 'New York, USA', 'John Smith', 'Approved');

INSERT INTO raw_material_master (material_id, material_name, supplier_id, material_type, unit)
VALUES ('MAT-001', 'Beef Prime Cut', 1, 'Meat', 'kg');

INSERT INTO process_master (process_id, process_name, sequence)
VALUES ('PROC-001', 'Cooking', 1), ('PROC-002', 'Grinding', 2), ('PROC-003', 'Mixing', 3), ('PROC-004', 'Packaging', 4);

INSERT INTO parameter_master (parameter_id, parameter_name, process_id, unit)
VALUES ('PARAM-001', 'Temperature', 1, '°C'), ('PARAM-002', 'Metal Detection', 2, 'mm');

INSERT INTO ccp_master (ccp_number, process_id, parameter_id, lower_limit, upper_limit, unit, critical_control_point)
VALUES (1, 1, 1, 75, 85, '°C', 'Cooking Temperature'), (2, 2, 2, 0, 2.0, 'mm', 'Metal Detection');
