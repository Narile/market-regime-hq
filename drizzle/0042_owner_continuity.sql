-- Only one preceding Tiingo window per name. Never a settlement input.
CREATE TABLE hq_preview_prior (
  symbol TEXT PRIMARY KEY, through_day TEXT NOT NULL, received TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source='Tiingo EOD'), bars TEXT NOT NULL
) WITHOUT ROWID;
--> statement-breakpoint
-- Operational categories only. No prices, response bodies or credentials.
CREATE TABLE hq_window_diagnostics (
 id INTEGER PRIMARY KEY, observed_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 day TEXT NOT NULL, symbol TEXT NOT NULL, reason TEXT NOT NULL,
 http INTEGER, through_day TEXT, defects TEXT NOT NULL CHECK(json_valid(defects))
);
