-- Two replaceable, private preview records. No relationship to the official
-- tape, immutable journal, confirmation, market alerts or research tables.
CREATE TABLE IF NOT EXISTS hq_quote_preview (
  scope TEXT PRIMARY KEY CHECK(scope IN ('funds','indices')),
  day TEXT NOT NULL,
  requested INTEGER NOT NULL,
  quotes TEXT NOT NULL CHECK(json_valid(quotes))
);
