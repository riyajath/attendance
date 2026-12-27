-- Employee Attendance initial D1 schema (data-model.md)

CREATE TABLE IF NOT EXISTS offices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS status_types (
  code TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  is_selectable INTEGER NOT NULL DEFAULT 1,
  auto_carry_forward INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
  employee_code TEXT PRIMARY KEY,
  sno INTEGER NOT NULL,
  name TEXT,
  designation TEXT NOT NULL,
  office_id INTEGER NOT NULL REFERENCES offices(id),
  status TEXT NOT NULL CHECK(status IN ('Active','Inactive','Vacant')),
  is_retired INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_employees_office_sno ON employees(office_id, sno);

CREATE TABLE IF NOT EXISTS employee_listed_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code TEXT NOT NULL REFERENCES employees(employee_code),
  start_date TEXT NOT NULL,
  deactivated_date TEXT
);
CREATE INDEX IF NOT EXISTS idx_listed_emp_start ON employee_listed_periods(employee_code, start_date);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  server_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  holiday_date TEXT NOT NULL,
  office_id INTEGER NOT NULL REFERENCES offices(id),
  is_cancelled INTEGER NOT NULL DEFAULT 0,
  declared_by INTEGER REFERENCES users(id),
  declared_at TEXT NOT NULL,
  cancelled_by INTEGER REFERENCES users(id),
  cancelled_at TEXT,
  UNIQUE (holiday_date, office_id)
);

CREATE TABLE IF NOT EXISTS attendance_entries (
  employee_code TEXT NOT NULL REFERENCES employees(employee_code),
  work_date TEXT NOT NULL,
  status_code TEXT NOT NULL REFERENCES status_types(code),
  source TEXT NOT NULL CHECK(source IN ('user','system_cutoff','system_carry_forward','system_holiday')),
  set_by INTEGER REFERENCES users(id),
  client_edit_at TEXT,
  server_updated_at TEXT NOT NULL,
  reason TEXT,
  PRIMARY KEY (employee_code, work_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_entries(work_date, employee_code);

CREATE TABLE IF NOT EXISTS entry_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code TEXT NOT NULL REFERENCES employees(employee_code),
  work_date TEXT NOT NULL,
  old_status TEXT,
  old_source TEXT,
  new_status TEXT,
  new_source TEXT,
  changed_by INTEGER REFERENCES users(id),
  changed_at TEXT NOT NULL,
  reason TEXT,
  action TEXT NOT NULL CHECK(action IN ('set','bulk_mark','clear','cutoff','carry_forward','holiday_declare','holiday_cancel','conflict_override'))
);
CREATE INDEX IF NOT EXISTS idx_history_entry ON entry_history(employee_code, work_date, id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_runs (
  job_name TEXT NOT NULL CHECK(job_name IN ('carry_forward','cutoff')),
  run_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('ok','failed')),
  ran_at TEXT NOT NULL,
  PRIMARY KEY (job_name, run_date)
);

-- Canonical status types (mark-attendance.md)
INSERT OR IGNORE INTO status_types (code, full_name, is_selectable, auto_carry_forward, is_hidden, sort_order) VALUES
  ('P',       'Present',            1, 0, 0,  1),
  ('CL',      'Casual Leave',       1, 0, 0,  2),
  ('EL',      'Earned Leave',       1, 1, 0,  3),
  ('ML',      'Medical Leave',      1, 1, 0,  4),
  ('RH',      'Restricted Holiday', 1, 0, 0,  5),
  ('UEL',     'Un-earned Leave',    1, 1, 0,  6),
  ('CH',      'Compensate Holiday', 1, 0, 0,  7),
  ('MAL',     'Maternity Leave',    1, 0, 0,  8),
  ('PER',     'Permission',         1, 0, 0,  9),
  ('SP',      'Special Permission', 1, 0, 0, 10),
  ('D',       'Deputation',         1, 0, 0, 11),
  ('O',       'Other Duty',         1, 0, 0, 12),
  ('C',       'Camp',               1, 0, 0, 13),
  ('TR',      'Training',           1, 0, 0, 14),
  ('NA',      'Not Attended',       1, 1, 0, 15),
  ('V',       'Vacant',             0, 0, 0, 16),
  ('HOLIDAY', 'Holiday',            0, 0, 0, 17);

-- Default settings (data-model.md)
INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('timezone',     'Asia/Kolkata', '2026-01-01T00:00:00.000Z'),
  ('cutoff_time',  '11:00',        '2026-01-01T00:00:00.000Z'),
  ('go_live_date', '2026-01-01',   '2026-01-01T00:00:00.000Z');
