-- Research-only companion to the existing, immutable EW journal.
-- One registration per protocol, one observation per close and one
-- subsequent outcome per origin/horizon. Never replace a missed observation.
CREATE TABLE hq_ew_trials (
  protocol TEXT NOT NULL,
  event TEXT NOT NULL CHECK(event IN ('REGISTER','OBSERVE','OUTCOME')),
  day TEXT NOT NULL,
  horizon INTEGER NOT NULL CHECK(horizon IN (0,63,126,252)),
  written TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  body TEXT NOT NULL CHECK(json_valid(body)),
  digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
  PRIMARY KEY(protocol,event,day,horizon),
  CHECK(COALESCE(json_extract(body,'$.version') IS protocol AND json_extract(body,'$.event') IS event AND
    json_extract(body,'$.day') IS day AND json_extract(body,'$.horizon') IS horizon AND
    json_extract(body,'$.allocation_authority_pct') IS 0 AND json_extract(body,'$.alert_authority_pct') IS 0 AND
    json_extract(body,'$.confidence_change') IS 0 AND json_extract(body,'$.changes_the_share') IS 0 AND
    ((event='REGISTER' AND day='' AND horizon=0) OR
     (event='OBSERVE' AND horizon=0 AND length(day)=10 AND
       written>=json_extract(body,'$.close') AND written<json_extract(body,'$.next_open') AND
       json_extract(body,'$.decision_time')>=json_extract(body,'$.close') AND
       json_extract(body,'$.decision_time')<json_extract(body,'$.next_open')) OR
     (event='OUTCOME' AND horizon>0 AND length(day)=10 AND written>=json_extract(body,'$.maturity_close'))),0))
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER ew_trials_register BEFORE INSERT ON hq_ew_trials
WHEN NEW.written IS NOT strftime('%Y-%m-%dT%H:%M:%fZ','now') OR
  EXISTS(SELECT 1 FROM hq_ew_trials WHERE digest=NEW.digest OR
    (protocol=NEW.protocol AND event=NEW.event AND horizon=NEW.horizon AND
      (day=NEW.day OR (NEW.event='OBSERVE' AND day>NEW.day)))) OR
  (NEW.event!='REGISTER' AND NOT EXISTS(SELECT 1 FROM hq_ew_trials
    WHERE protocol=NEW.protocol AND event='REGISTER' AND digest=json_extract(NEW.body,'$.registration') AND written<=NEW.written)) OR
  (NEW.event='OUTCOME' AND NOT EXISTS(SELECT 1 FROM hq_ew_trials
    WHERE protocol=NEW.protocol AND event='OBSERVE' AND day=NEW.day AND digest=json_extract(NEW.body,'$.origin')))
BEGIN SELECT RAISE(ABORT,'Unregistered, late or duplicate comparison'); END;
--> statement-breakpoint
CREATE TRIGGER ew_trials_delete BEFORE DELETE ON hq_ew_trials BEGIN SELECT RAISE(ABORT,'Preserve comparison'); END;
--> statement-breakpoint
CREATE TRIGGER ew_trials_update BEFORE UPDATE ON hq_ew_trials BEGIN SELECT RAISE(ABORT,'Sealed comparison'); END;
