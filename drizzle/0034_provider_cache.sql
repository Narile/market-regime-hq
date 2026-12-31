-- A replaceable, bounded cache. No links to the verified close or the ledger.
CREATE TABLE IF NOT EXISTS hq_feed_windows (
  symbol TEXT PRIMARY KEY,
  through_day TEXT NOT NULL,
  received TEXT NOT NULL,
  source TEXT NOT NULL,
  bars TEXT NOT NULL CHECK(json_valid(bars))
);
CREATE TABLE IF NOT EXISTS hq_feed_checks (
  day TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK(slot IN (1,2)),
  started INTEGER NOT NULL,
  summary TEXT CHECK(summary IS NULL OR json_valid(summary)),
  PRIMARY KEY(day,slot)
);
