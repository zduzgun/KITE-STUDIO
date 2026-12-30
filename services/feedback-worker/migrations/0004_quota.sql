-- SPDX-License-Identifier: Apache-2.0
-- IP-free aggregate minute/day quota counters applied independently to both SURVEY_DB and BUG_DB.
-- Strictly preserves the zero-IP-in-D1 privacy invariant (keyed only by endpoint + UTC window).

CREATE TABLE IF NOT EXISTS feedback_quota (
  endpoint TEXT NOT NULL,
  window_key TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (endpoint, window_key)
);
