-- A bounded, replaceable side cache. Never feeds settlement or alerts.
CREATE TABLE IF NOT EXISTS slope640 (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  day TEXT NOT NULL,
  started INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload))
);
