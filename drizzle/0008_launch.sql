-- v3 follows the v2 head. No existing row or seal is re-encoded.
CREATE TABLE audit465(
 audit_id INTEGER PRIMARY KEY,
 core_id INTEGER REFERENCES seals46(row_id),
 slot INTEGER NOT NULL CHECK(slot BETWEEN -1 AND 3),
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 previous_sha256 TEXT NOT NULL CHECK(length(previous_sha256)=64),
 row_sha256 TEXT NOT NULL UNIQUE CHECK(length(row_sha256)=64),
 UNIQUE(core_id,slot),
 CHECK(core_id IS NOT NULL OR json_extract(payload,'$.entryType')='GENESIS_HANDOFF')
);
--> statement-breakpoint
CREATE UNIQUE INDEX handoffs465 ON audit465(json_extract(payload,'$.mode')) WHERE core_id IS NULL;
--> statement-breakpoint
CREATE VIEW journal465 AS SELECT * FROM audit464 UNION ALL SELECT * FROM audit465;
--> statement-breakpoint
CREATE TRIGGER sequence465 BEFORE INSERT ON audit465
WHEN NEW.audit_id!=COALESCE((SELECT max(audit_id) FROM journal465),-1)+1
 OR NEW.previous_sha256!=COALESCE((SELECT row_sha256 FROM journal465 ORDER BY audit_id DESC LIMIT 1),lower(hex(zeroblob(32))))
 OR EXISTS(SELECT 1 FROM journal465 WHERE row_sha256=NEW.row_sha256 OR (core_id=NEW.core_id AND slot=NEW.slot))
 OR (NEW.core_id IS NULL AND EXISTS(SELECT 1 FROM audit465 WHERE core_id IS NULL AND json_extract(payload,'$.mode')=json_extract(NEW.payload,'$.mode')))
BEGIN SELECT RAISE(ABORT,'Invalid journal sequence'); END;
--> statement-breakpoint
CREATE TRIGGER freeze464 BEFORE INSERT ON audit464 BEGIN SELECT RAISE(ABORT,'Archived journal'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_update465 BEFORE UPDATE ON audit465 BEGIN SELECT RAISE(ABORT,'Immutable audit'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_delete465 BEFORE DELETE ON audit465 BEGIN SELECT RAISE(ABORT,'Immutable audit'); END;
--> statement-breakpoint
CREATE TABLE staged465(day TEXT PRIMARY KEY, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)));
--> statement-breakpoint
CREATE TABLE tie_evidence465(day TEXT NOT NULL, slot INTEGER NOT NULL, checked_at TEXT NOT NULL, status TEXT NOT NULL, quotes TEXT NOT NULL CHECK(json_valid(quotes)), PRIMARY KEY(day,slot));
--> statement-breakpoint
CREATE TABLE proof465(day TEXT PRIMARY KEY, started INTEGER NOT NULL, payload TEXT CHECK(json_valid(payload)));
--> statement-breakpoint
CREATE TABLE receipts465(id INTEGER PRIMARY KEY, job_name TEXT NOT NULL,run_at_et TEXT NOT NULL,market_date TEXT NOT NULL,status TEXT NOT NULL,symbols_verified INTEGER NOT NULL CHECK(symbols_verified BETWEEN 0 AND 12));
--> statement-breakpoint
CREATE TRIGGER immutable_receipt465 BEFORE UPDATE ON receipts465 BEGIN SELECT RAISE(ABORT,'Immutable receipt'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_receipt_delete465 BEFORE DELETE ON receipts465 BEGIN SELECT RAISE(ABORT,'Immutable receipt'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_tie465 BEFORE UPDATE ON tie_evidence465 BEGIN SELECT RAISE(ABORT,'Immutable quote evidence'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_tie_delete465 BEFORE DELETE ON tie_evidence465 BEGIN SELECT RAISE(ABORT,'Immutable quote evidence'); END;
