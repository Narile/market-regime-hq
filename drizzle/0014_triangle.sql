-- Independent display cache. No keys or writes to the decision ledger.
CREATE TABLE IF NOT EXISTS triangle632 (
  day TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  paired INTEGER NOT NULL CHECK(paired IN (0,1)),
  payload TEXT NOT NULL CHECK(json_valid(payload))
);
