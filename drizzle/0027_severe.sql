-- Only the sealed SD-1 records. No references or triggers on the operating book.
CREATE TABLE severe_journal (
 study TEXT NOT NULL CHECK (study='sd-1'), day TEXT NOT NULL,
 event TEXT NOT NULL CHECK(event IN ('PROTOCOL','FIT','ISSUE','DUE63','DUE126')),
 recorded TEXT NOT NULL,body TEXT NOT NULL CHECK(json_valid(body)),digest TEXT NOT NULL,
 PRIMARY KEY(study,day,event),UNIQUE(digest),
 CHECK(length(digest)=64 AND json_extract(body,'$.study') IS study AND json_extract(body,'$.day') IS day
  AND json_extract(body,'$.event') IS event AND json_extract(body,'$.recorded') IS recorded
  AND json_extract(body,'$.allocation_authority_pct') IS 0 AND json_extract(body,'$.alert_authority_pct') IS 0
  AND json_extract(body,'$.confidence_change') IS 0),
 CHECK(event!='ISSUE' OR (json_array_length(body,'$.forecasts') IS 22 AND
  (json_extract(body,'$.n') IS 0 OR (json_extract(body,'$.next_open') IS NOT NULL AND
  recorded<json_extract(body,'$.next_open') AND json_type(body,'$.source.base_seal') IS 'text'
  AND json_type(body,'$.decision_in_force.source.base_seal') IS 'text'))))
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER sd1_immutable BEFORE UPDATE ON severe_journal BEGIN SELECT RAISE(ABORT,'Frozen study'); END;
--> statement-breakpoint
CREATE TRIGGER sd1_preserve BEFORE DELETE ON severe_journal BEGIN SELECT RAISE(ABORT,'Preserve study'); END;
--> statement-breakpoint
CREATE TRIGGER sd1_first BEFORE INSERT ON severe_journal
WHEN EXISTS(SELECT 1 FROM severe_journal WHERE (study=NEW.study AND day=NEW.day AND event=NEW.event) OR digest=NEW.digest)
BEGIN SELECT RAISE(ABORT,'Duplicate study record'); END;
