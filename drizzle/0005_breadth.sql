-- Disposable single-session cache. No writes to trading history.
CREATE TABLE breadth_cache (
 id INTEGER PRIMARY KEY CHECK(id=1),
 day TEXT NOT NULL,
 started INTEGER NOT NULL,
 payload TEXT CHECK(payload IS NULL OR json_valid(payload))
);
