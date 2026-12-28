-- Isolated read model. No foreign keys or writes to the decision ledger.
CREATE TABLE IF NOT EXISTS growth631 (
  day TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  payload TEXT,
  dollar TEXT
);
