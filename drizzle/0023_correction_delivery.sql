-- Delivery coordination only. Existing receipts and sealed rows remain immutable.
CREATE TABLE IF NOT EXISTS correction_delivery (
  market_date TEXT PRIMARY KEY,
  claimed_at TEXT NOT NULL,
  completed TEXT CHECK(completed IS NULL OR json_valid(completed))
);
