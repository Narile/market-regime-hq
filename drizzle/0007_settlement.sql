-- The original book and seals remain the independent Core close record.
-- Position zero is the handoff. Each subsequent entry binds a Core seal.
CREATE TABLE audit464(
  audit_id INTEGER PRIMARY KEY CHECK(audit_id >= 0),
  core_id INTEGER REFERENCES seals46(row_id),
  slot INTEGER NOT NULL CHECK(slot BETWEEN -1 AND 2),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  previous_sha256 TEXT NOT NULL CHECK(length(previous_sha256)=64),
  row_sha256 TEXT NOT NULL UNIQUE CHECK(length(row_sha256)=64),
  CHECK((audit_id=0 AND core_id IS NULL AND slot=0) OR (audit_id>0 AND core_id IS NOT NULL)),
  UNIQUE(core_id,slot)
);
--> statement-breakpoint
CREATE TRIGGER sequence464 BEFORE INSERT ON audit464
WHEN NEW.audit_id!=COALESCE((SELECT max(audit_id) FROM audit464),-1)+1
 OR NEW.previous_sha256!=COALESCE((SELECT row_sha256 FROM audit464 ORDER BY audit_id DESC LIMIT 1),lower(hex(zeroblob(32))))
 OR EXISTS(SELECT 1 FROM audit464 WHERE row_sha256=NEW.row_sha256 OR (core_id=NEW.core_id AND slot=NEW.slot))
BEGIN SELECT RAISE(ABORT,'Invalid audit sequence'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_update464 BEFORE UPDATE ON audit464 BEGIN SELECT RAISE(ABORT,'Immutable settlement'); END;
--> statement-breakpoint
CREATE TRIGGER immutable_delete464 BEFORE DELETE ON audit464 BEGIN SELECT RAISE(ABORT,'Immutable settlement'); END;
