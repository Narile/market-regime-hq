-- New advisory namespace only. Original settlement and research journals are never migrated.
CREATE TABLE hq_observations88 (
  kind TEXT NOT NULL CHECK(kind IN ('close','capital','context')),
  series TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IS date(period)),
  revision TEXT NOT NULL,
  identity TEXT NOT NULL CHECK(length(identity)=64),
  digest TEXT NOT NULL CHECK(length(digest)=64),
  parent TEXT,
  body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.allocation_authority_pct') IS 0
       AND json_extract(body,'$.alert_authority_pct') IS 0 AND json_extract(body,'$.confidence_change') IS 0
       AND json_extract(body,'$.changes_the_share') IS 0),
  receipt TEXT NOT NULL CHECK(length(receipt)=64),
  stored_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (identity,digest)
);
CREATE INDEX hq_observations88_period ON hq_observations88(kind,period,revision);
CREATE TRIGGER hq_observations88_update BEFORE UPDATE ON hq_observations88
BEGIN SELECT RAISE(ABORT,'Immutable observation'); END;
CREATE TRIGGER hq_observations88_delete BEFORE DELETE ON hq_observations88
BEGIN SELECT RAISE(ABORT,'Immutable observation'); END;
CREATE TRIGGER hq_observations88_reinsert BEFORE INSERT ON hq_observations88
WHEN EXISTS(SELECT 1 FROM hq_observations88 WHERE identity=NEW.identity AND digest=NEW.digest)
BEGIN SELECT RAISE(IGNORE); END;
