-- One immutable set of actual Yahoo bars per session. No ledger changes.
CREATE TABLE IF NOT EXISTS yahoo_eod_bars (
  day TEXT PRIMARY KEY,
  observed_at TEXT NOT NULL,
  bars TEXT NOT NULL CHECK(json_valid(bars))
);

-- Persist provenance alongside the retry. The signed check is never updated.
CREATE TABLE IF NOT EXISTS yahoo_eod_reuse (
  day TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  symbols TEXT NOT NULL CHECK(json_valid(symbols))
);
