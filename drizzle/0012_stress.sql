-- Disposable performance cache, separate from decisions and receipts.
CREATE TABLE IF NOT EXISTS stress520 (
  id INTEGER PRIMARY KEY CHECK(id=1),
  through TEXT NOT NULL,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL
);
