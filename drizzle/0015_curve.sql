-- Daily index pairs and their derived radar, independent of Core and its seals.
CREATE TABLE IF NOT EXISTS curve633 (
  day TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload))
);
