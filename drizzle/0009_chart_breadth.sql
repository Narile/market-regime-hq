-- Independent display history. No settlement tables, receipts or triggers change.
CREATE TABLE IF NOT EXISTS chart_breadth (
  day TEXT PRIMARY KEY,
  count_above INTEGER NOT NULL CHECK(count_above BETWEEN 0 AND 9)
);
