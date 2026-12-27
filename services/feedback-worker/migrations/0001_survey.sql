-- Private D1 schema for KITE Studio post-usage survey responses (SURVEY_DB)
-- Zero IP addresses, zero names, zero emails stored here.
-- Retention target: prune identifiable institution rows after 12-24 months per published policy.

CREATE TABLE IF NOT EXISTS survey_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  schema_version INTEGER NOT NULL DEFAULT 1,
  app_version TEXT NOT NULL,
  usage_category TEXT NOT NULL CHECK (
    usage_category IN ('academic', 'commercial', 'both', 'education_personal')
  ),
  institution TEXT,
  country TEXT,
  primary_workflows_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_survey_created_at ON survey_responses(created_at);
CREATE INDEX IF NOT EXISTS idx_survey_category ON survey_responses(usage_category);
