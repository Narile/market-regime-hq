-- Extend immutable history without changing any prior reading or correction.
CREATE TABLE seals46(
 row_id INTEGER PRIMARY KEY REFERENCES book45(row_id),
 primary_vendor TEXT NOT NULL,
 secondary_crosscheck_status TEXT NOT NULL,
 previous_sha256 TEXT NOT NULL CHECK(length(previous_sha256)=64),
 row_sha256 TEXT NOT NULL UNIQUE CHECK(length(row_sha256)=64)
);
--> statement-breakpoint
CREATE TRIGGER sequence46 BEFORE INSERT ON seals46 WHEN NEW.row_id!=COALESCE((SELECT max(row_id) FROM seals46),0)+1 OR NEW.previous_sha256!=COALESCE((SELECT row_sha256 FROM seals46 ORDER BY row_id DESC LIMIT 1),lower(hex(zeroblob(32)))) OR EXISTS(SELECT 1 FROM seals46 WHERE row_sha256=NEW.row_sha256 OR row_id=NEW.row_id) BEGIN SELECT RAISE(ABORT,'Invalid ledger sequence'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_update46 BEFORE UPDATE ON seals46 BEGIN SELECT RAISE(ABORT,'Immutable digest'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_delete46 BEFORE DELETE ON seals46 BEGIN SELECT RAISE(ABORT,'Immutable digest'); END;
--> statement-breakpoint
CREATE VIEW ledger46 AS SELECT b.*,s.primary_vendor,s.secondary_crosscheck_status,s.previous_sha256,s.row_sha256 FROM book45 b LEFT JOIN seals46 s ON s.row_id=b.row_id;
--> statement-breakpoint
CREATE TABLE discrepancies46(day TEXT PRIMARY KEY,detected INTEGER NOT NULL,details TEXT NOT NULL,reviewed INTEGER,reason TEXT);
--> statement-breakpoint
CREATE TRIGGER freeze_decision46 BEFORE INSERT ON book45 WHEN NEW.decision=1 AND EXISTS(SELECT 1 FROM discrepancies46 WHERE day=NEW.reading_date_et AND reviewed IS NULL) BEGIN SELECT RAISE(ABORT,'Manual verification required'); END;
