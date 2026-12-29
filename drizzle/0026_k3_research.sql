-- Independent append-only study. No FK, trigger or write against the operating book.
CREATE TABLE k3_journal (
 study TEXT NOT NULL, day TEXT NOT NULL, event TEXT NOT NULL,
 recorded TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), digest TEXT NOT NULL,
 PRIMARY KEY(study,day,event),
 CHECK(length(digest)=64 AND json_extract(body,'$.study') IS study AND json_extract(body,'$.day') IS day
  AND json_extract(body,'$.event') IS event AND json_extract(body,'$.recorded') IS recorded
  AND json_extract(body,'$.allocation_authority_pct') IS 0 AND json_extract(body,'$.alert_authority_pct') IS 0
  AND json_extract(body,'$.confidence_change') IS 0),
 CHECK(event!='ISSUE' OR (json_array_length(body,'$.forecasts') IS 19 AND
   (json_extract(body,'$.verified') IS 1 OR json_extract(body,'$.n_issued') IS 0)))
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER k3_immutable BEFORE UPDATE ON k3_journal BEGIN SELECT RAISE(ABORT,'Frozen K3 record'); END;
--> statement-breakpoint
CREATE TRIGGER k3_preserve BEFORE DELETE ON k3_journal BEGIN SELECT RAISE(ABORT,'Preserve K3 history'); END;
--> statement-breakpoint
CREATE TRIGGER k3_first BEFORE INSERT ON k3_journal
WHEN EXISTS(SELECT 1 FROM k3_journal WHERE study=NEW.study AND day=NEW.day AND event=NEW.event)
BEGIN SELECT RAISE(ABORT,'Duplicate K3 record'); END;
