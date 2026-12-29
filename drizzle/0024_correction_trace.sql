-- No changes to the ledger, existing claims or receipt records.
CREATE TABLE IF NOT EXISTS correction_trace (
 market_date TEXT PRIMARY KEY REFERENCES correction_delivery(market_date),
 last_attempt_at TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 1,
 prepared TEXT CHECK(prepared IS NULL OR json_valid(prepared))
);
