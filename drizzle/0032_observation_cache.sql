-- Replaceable vendor downloads only. No references to, or writes into,
-- settlement, forecast or verified daily journals.
CREATE TABLE IF NOT EXISTS hq_observation_cache (
  series TEXT PRIMARY KEY,
  through_day TEXT NOT NULL,
  received TEXT NOT NULL,
  csv TEXT NOT NULL CHECK(length(csv)>24)
);
