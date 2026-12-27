-- Private D1 schema for KITE Studio private bug reports (BUG_DB)
-- Strictly separated from survey responses and never auto-published to public GitHub Issues.

CREATE TABLE IF NOT EXISTS bug_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  schema_version INTEGER NOT NULL DEFAULT 1,
  app_version TEXT NOT NULL,
  error_code TEXT,
  description TEXT NOT NULL,
  contact_email TEXT,
  diagnostics_json TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'triaged', 'resolved', 'deleted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bug_created_at ON bug_reports(created_at);
CREATE INDEX IF NOT EXISTS idx_bug_status ON bug_reports(status);
CREATE INDEX IF NOT EXISTS idx_bug_error_code ON bug_reports(error_code);
