-- One complete immutable edition per checked revision. No mutable pointer or
-- per-panel keys. Readers resolve the newest edition using one statement.
CREATE TABLE hq_official_closes (
  day TEXT NOT NULL CHECK(day IS date(day)),
  revision INTEGER NOT NULL CHECK(revision>0),
  published TEXT NOT NULL,
  seal TEXT NOT NULL CHECK(length(seal)=64),
  body TEXT NOT NULL CHECK(json_valid(body)),
  digest TEXT NOT NULL CHECK(length(digest)=64),
  PRIMARY KEY(day,revision)
);
--> statement-breakpoint
CREATE TRIGGER hq_close_no_update BEFORE UPDATE ON hq_official_closes
BEGIN SELECT RAISE(ABORT,'immutable edition'); END;
--> statement-breakpoint
CREATE TRIGGER hq_close_no_delete BEFORE DELETE ON hq_official_closes
BEGIN SELECT RAISE(ABORT,'immutable edition'); END;
--> statement-breakpoint
CREATE TABLE hq_close_stages (
  day TEXT NOT NULL CHECK(day IS date(day)), slot TEXT NOT NULL,
  started INTEGER NOT NULL, result TEXT CHECK(result IS NULL OR json_valid(result)),
  PRIMARY KEY(day,slot)
);
