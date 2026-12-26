-- Each slot is spent before network I/O, even on worker interruption.
CREATE TABLE eod_checks (
 day TEXT NOT NULL,
 slot INTEGER NOT NULL CHECK(slot IN (1,2)),
 started INTEGER NOT NULL,
 payload TEXT CHECK(payload IS NULL OR json_valid(payload)),
 PRIMARY KEY(day,slot)
);
