-- AMS availability data (FENZ Availability Management System).
--
-- members.employee_number is the FENZ employee number. It links a member to
-- the AMS export, which identifies people by EmployeeNumber. It is unique when
-- set and NULL when unknown.
--
-- ams_imports holds one row per uploaded AMS "availability detail" CSV: the
-- brigade and the period the file covers (window_start / window_end, UTC ISO)
-- plus the import counts. The union of the windows is the period the stored
-- data covers.
--
-- ams_status_events holds one row per status change. started_at is the real
-- start of the status (the file's ProfileUpdatedDate - the first row of each
-- member is cut at the window start, so FromDate is not the real start there).
-- ended_at is the end as far as it is known. is_open = 1 means the status was
-- still current at the end of the file's window, so ended_at is only the window
-- end and a later upload may extend or close it.
-- A status change is identified by (employee_number, started_at, status), which
-- is what stops overlapping uploads from storing the same change twice.
-- All times are UTC ISO 8601 text, so they sort and compare as strings.
--
-- NOTE: the migration runner splits this file on semicolons, so comments must
-- never contain one.

ALTER TABLE members ADD COLUMN employee_number TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_employee_number
  ON members(employee_number) WHERE employee_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS ams_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT,
  file_hash TEXT NOT NULL,
  brigade_name TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  member_count INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  unchanged_count INTEGER NOT NULL DEFAULT 0,
  conflict_count INTEGER NOT NULL DEFAULT 0,
  warnings TEXT NOT NULL DEFAULT '[]',
  imported_by TEXT,
  imported_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ams_imports_hash ON ams_imports(file_hash);

CREATE TABLE IF NOT EXISTS ams_status_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_number TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  brigade_name TEXT,
  status TEXT NOT NULL,
  status_group TEXT NOT NULL,
  reason TEXT,
  updated_by TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  is_open INTEGER NOT NULL DEFAULT 0,
  import_id INTEGER REFERENCES ams_imports(id) ON DELETE SET NULL,
  updated_import_id INTEGER REFERENCES ams_imports(id) ON DELETE SET NULL,
  UNIQUE (employee_number, started_at, status)
);

CREATE INDEX IF NOT EXISTS idx_ams_events_member_time ON ams_status_events(employee_number, started_at);
CREATE INDEX IF NOT EXISTS idx_ams_events_started ON ams_status_events(started_at);
CREATE INDEX IF NOT EXISTS idx_ams_events_ended ON ams_status_events(ended_at)
