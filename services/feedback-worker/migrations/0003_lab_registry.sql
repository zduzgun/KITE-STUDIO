-- Voluntary verified laboratory & publication registration table (in SURVEY_DB)
-- Zero IP addresses stored. Separate explicit consents for contact and public listing.
-- `verified` remains 0 until manually reviewed by the maintainer.

CREATE TABLE IF NOT EXISTS lab_registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  lab_name TEXT NOT NULL,
  institution TEXT NOT NULL,
  country TEXT NOT NULL,
  sector TEXT NOT NULL CHECK (
    sector IN ('academic', 'biotech_pharma', 'government_nonprofit', 'hospital_clinical', 'education')
  ),
  team_size TEXT NOT NULL CHECK (
    team_size IN ('1', '2-5', '6-15', '16-50', '50+')
  ),
  contact_name TEXT,
  contact_email TEXT,
  website_url TEXT,
  publication_doi TEXT,
  primary_workflows_json TEXT NOT NULL DEFAULT '[]',
  consent_contact INTEGER NOT NULL DEFAULT 0 CHECK (consent_contact IN (0, 1)),
  consent_public_listing INTEGER NOT NULL DEFAULT 0 CHECK (consent_public_listing IN (0, 1)),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lab_created_at ON lab_registrations(created_at);
CREATE INDEX IF NOT EXISTS idx_lab_sector ON lab_registrations(sector);
CREATE INDEX IF NOT EXISTS idx_lab_verified ON lab_registrations(verified);
