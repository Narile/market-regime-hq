-- EW-1 has no triggers on, or write links to, any operational table.
CREATE TABLE hq_ew (
 model_id TEXT NOT NULL CHECK(model_id IN ('sd-1','sd-2','ew_bench_lights_sma200_vix')),
 as_of_close_date TEXT NOT NULL, schema_version TEXT NOT NULL,
 recorded_at_utc TEXT NOT NULL, next_session_open_utc TEXT NOT NULL,
 persisted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), body TEXT NOT NULL CHECK(json_valid(body)),
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
 PRIMARY KEY(model_id,as_of_close_date,schema_version),
 CHECK(json_extract(body,'$.schema_version') IS schema_version AND
       json_extract(body,'$.record_meta.model_id') IS model_id AND
       json_extract(body,'$.record_meta.as_of_close_date') IS as_of_close_date AND
       json_extract(body,'$.record_meta.recorded_at_utc') IS recorded_at_utc AND
       json_extract(body,'$.record_meta.next_session_open_utc') IS next_session_open_utc AND
       json_extract(body,'$.engine_contract.overlay_live_weight') IS 0 AND
       json_extract(body,'$.allocation_authority_pct') IS 0 AND
       json_extract(body,'$.record_meta.status') IS NOT NULL AND
       json_extract(body,'$.record_meta.status') IN ('FORECAST','ABSTENTION') AND
       recorded_at_utc<next_session_open_utc AND persisted_at<next_session_open_utc)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER ew_new BEFORE INSERT ON hq_ew
WHEN NEW.persisted_at IS NOT strftime('%Y-%m-%dT%H:%M:%fZ','now') OR
 EXISTS(SELECT 1 FROM hq_ew WHERE digest=NEW.digest OR
 (model_id=NEW.model_id AND schema_version=NEW.schema_version AND (as_of_close_date>=NEW.as_of_close_date OR recorded_at_utc>=NEW.recorded_at_utc)))
BEGIN SELECT RAISE(ABORT,'Invalid or duplicate shadow issue'); END;
--> statement-breakpoint
CREATE TRIGGER ew_keep BEFORE DELETE ON hq_ew BEGIN SELECT RAISE(ABORT,'Preserve shadow issue'); END;
--> statement-breakpoint
CREATE TRIGGER ew_lock BEFORE UPDATE ON hq_ew BEGIN SELECT RAISE(ABORT,'Sealed shadow issue'); END;
--> statement-breakpoint
CREATE TABLE hq_ew_check (
 model_id TEXT NOT NULL, day TEXT NOT NULL, version TEXT NOT NULL,
 checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 digest TEXT, status TEXT NOT NULL CHECK(status IN ('VERIFIED','FAILED','GAP_PRESERVED')),
 reason TEXT, PRIMARY KEY(model_id,day,version,status)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER ew_check_new BEFORE INSERT ON hq_ew_check
WHEN NEW.checked_at IS NOT strftime('%Y-%m-%dT%H:%M:%fZ','now') OR
 EXISTS(SELECT 1 FROM hq_ew_check WHERE model_id=NEW.model_id AND day=NEW.day AND version=NEW.version AND status=NEW.status)
BEGIN SELECT RAISE(ABORT,'Duplicate receipt'); END;
--> statement-breakpoint
CREATE TRIGGER ew_check_keep BEFORE DELETE ON hq_ew_check BEGIN SELECT RAISE(ABORT,'Preserve receipt'); END;
--> statement-breakpoint
CREATE TRIGGER ew_check_lock BEFORE UPDATE ON hq_ew_check BEGIN SELECT RAISE(ABORT,'Sealed receipt'); END;
