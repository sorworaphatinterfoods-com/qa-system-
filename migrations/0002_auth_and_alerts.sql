-- Smart Factory Platform - Auth & Alerts Migration
-- Adds user authentication (role-based) and CCP deviation alerting.

-- ============================================
-- USERS (Authentication & Authorization)
-- ============================================
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT CHECK(role IN ('admin', 'manager', 'qa', 'auditor', 'viewer')) NOT NULL DEFAULT 'viewer',
  active BOOLEAN DEFAULT 1,
  last_login DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

-- ============================================
-- CCP DEVIATION ALERTS
-- ============================================
CREATE TABLE IF NOT EXISTS ccp_alert (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ccp_number INTEGER,
  critical_control_point TEXT,
  parameter_id INTEGER,
  batch_id INTEGER,
  inspection_id INTEGER,
  result_value DECIMAL(10,2),
  lower_limit DECIMAL(10,2),
  upper_limit DECIMAL(10,2),
  deviation_type TEXT CHECK(deviation_type IN ('Below Minimum', 'Above Maximum')),
  severity TEXT CHECK(severity IN ('Critical', 'High', 'Medium')) DEFAULT 'High',
  status TEXT CHECK(status IN ('Open', 'Acknowledged', 'Resolved')) DEFAULT 'Open',
  message TEXT,
  corrective_action TEXT,
  acknowledged_by TEXT,
  acknowledged_at DATETIME,
  notified BOOLEAN DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (parameter_id) REFERENCES parameter_master(id),
  FOREIGN KEY (batch_id) REFERENCES production_batch(id),
  FOREIGN KEY (inspection_id) REFERENCES inspection_record(id)
);

CREATE INDEX IF NOT EXISTS idx_ccp_alert_status ON ccp_alert(status);
CREATE INDEX IF NOT EXISTS idx_ccp_alert_batch ON ccp_alert(batch_id);
CREATE INDEX IF NOT EXISTS idx_ccp_alert_created ON ccp_alert(created_at);
