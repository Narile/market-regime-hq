-- Separate D1 journal. No foreign keys to operational tables or backfills.
CREATE TABLE six_capture (
 day TEXT NOT NULL, spec TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('REPLAY','PROSPECTIVE')),
 captured TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), tape TEXT NOT NULL CHECK(json_valid(tape)),
 PRIMARY KEY(day,spec,kind),
 CHECK (day IS json_extract(payload,'$.day') AND kind IS json_extract(payload,'$.kind')
   AND spec IS json_extract(payload,'$.spec') AND captured IS json_extract(payload,'$.captured')
   AND json_extract(payload,'$.allocation_authority_pct') IS 0
   AND json_type(payload,'$.vendors') IS 'object' AND json_type(payload,'$.sources') IS 'object'
   AND json_type(payload,'$.gates') IS 'object' AND json_type(payload,'$.warnings') IS 'object'
   AND json_extract(payload,'$.confidence_change') IS 0),
 CHECK ((kind='PROSPECTIVE' AND day>='2027-01-01') OR (kind='REPLAY' AND day<'2027-01-01'))
);
CREATE TABLE six_event (
 day TEXT NOT NULL, spec TEXT NOT NULL, kind TEXT NOT NULL, event TEXT NOT NULL, revision TEXT NOT NULL,
 recorded TEXT NOT NULL, evidence TEXT NOT NULL CHECK(json_valid(evidence)),
 PRIMARY KEY(day,spec,kind,event,revision),
 FOREIGN KEY(day,spec,kind) REFERENCES six_capture(day,spec,kind),
 CHECK (event IN ('CORRECTION','OUTCOME_21','OUTCOME_63') AND (event='CORRECTION' OR revision='first')),
 CHECK (json_extract(evidence,'$.allocation_authority_pct') IS 0 AND json_extract(evidence,'$.parent') IS day)
);
-- One isolated, bounded request batch per verified market date and scheduled slot.
CREATE TABLE six_attempt (
 day TEXT NOT NULL, slot TEXT NOT NULL, started INTEGER NOT NULL, PRIMARY KEY(day,slot)
);
CREATE TRIGGER six_fixed BEFORE UPDATE ON six_capture BEGIN SELECT RAISE(ABORT,'fixed research record'); END;
CREATE TRIGGER six_keep BEFORE DELETE ON six_capture BEGIN SELECT RAISE(ABORT,'fixed research record'); END;
CREATE TRIGGER six_unique BEFORE INSERT ON six_capture WHEN EXISTS(SELECT 1 FROM six_capture WHERE day=NEW.day AND spec=NEW.spec AND kind=NEW.kind) BEGIN SELECT RAISE(ABORT,'immutable origin'); END;
CREATE TRIGGER six_event_fixed BEFORE UPDATE ON six_event BEGIN SELECT RAISE(ABORT,'fixed research event'); END;
CREATE TRIGGER six_event_keep BEFORE DELETE ON six_event BEGIN SELECT RAISE(ABORT,'fixed research event'); END;
CREATE TRIGGER six_event_unique BEFORE INSERT ON six_event WHEN EXISTS(SELECT 1 FROM six_event WHERE day=NEW.day AND spec=NEW.spec AND kind=NEW.kind AND event=NEW.event AND revision=NEW.revision) BEGIN SELECT RAISE(ABORT,'immutable event'); END;
