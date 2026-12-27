-- Disposable display artifact. Never participates in decisions or settlement.
CREATE TABLE IF NOT EXISTS replay510 (
  id INTEGER PRIMARY KEY CHECK(id=1),
  through TEXT NOT NULL,
  revision INTEGER NOT NULL,
  archive BLOB NOT NULL
);
