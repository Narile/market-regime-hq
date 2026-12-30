-- Independent daily context and private split study. All storage times use the database clock.
-- Use canonical UTC instants with exactly three fractional digits. Application
-- checks the NYSE session, deadline, input timing, parent and outcome semantics.
CREATE TABLE hq_context_log (
  study TEXT NOT NULL CHECK(study IN ('hq-context-2','hq-split-1')),
  day TEXT NOT NULL CHECK(day IS date(day)),
  event TEXT NOT NULL CHECK(event IN ('ATTEMPT','CONFLICT','FREEZE','FIT','CLOSE','ISSUE','GAP','CROSSING','OUTCOME63','REVISION','RECONSTRUCTION')),
  revision TEXT NOT NULL CHECK(length(revision)>0),
  parent TEXT,
  cutoff TEXT,
  stored_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  record_id TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL CHECK(json_valid(body)),
  PRIMARY KEY(study,day,event,revision),
  CHECK(event IN ('REVISION','RECONSTRUCTION') OR revision='first'),
  CHECK(event!='REVISION' OR parent IS NOT NULL),
  CHECK(json_extract(body,'$.day') IS day AND json_extract(body,'$.study') IS study
    AND json_extract(body,'$.event') IS event
    AND json_extract(body,'$.allocation_authority_pct') IS 0
    AND json_extract(body,'$.confidence_change') IS 0
    AND json_extract(body,'$.alert_authority_pct') IS 0
    AND json_type(body,'$.changes_the_share') IS 'false'),
  CHECK(parent IS NULL OR event IN ('REVISION','RECONSTRUCTION')),
  CHECK(cutoff IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ',cutoff) IS cutoff),
  CHECK(event NOT IN ('ISSUE','CROSSING','CLOSE','ATTEMPT','FREEZE','FIT') OR
    (cutoff IS NOT NULL AND strftime('%Y-%m-%dT%H:%M:%fZ',cutoff) IS cutoff AND stored_at<=cutoff))
) WITHOUT ROWID;
--> statement-breakpoint
CREATE UNIQUE INDEX hq_context_issuance ON hq_context_log(study,day)
WHERE event IN ('ISSUE','GAP');
--> statement-breakpoint
CREATE TRIGGER hq_context_block_update BEFORE UPDATE ON hq_context_log
BEGIN SELECT RAISE(ABORT,'Immutable journal'); END;
--> statement-breakpoint
CREATE TRIGGER hq_context_block_delete BEFORE DELETE ON hq_context_log
BEGIN SELECT RAISE(ABORT,'Immutable journal'); END;
--> statement-breakpoint
CREATE TRIGGER hq_context_guard BEFORE INSERT ON hq_context_log
WHEN NEW.stored_at IS NOT strftime('%Y-%m-%dT%H:%M:%fZ','now')
 OR EXISTS(SELECT 1 FROM hq_context_log WHERE record_id=NEW.record_id OR
   (study=NEW.study AND day=NEW.day AND
    ((event=NEW.event AND revision=NEW.revision) OR
     (event IN ('ISSUE','GAP') AND NEW.event IN ('ISSUE','GAP')))))
 OR (NEW.parent IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM hq_context_log WHERE record_id=NEW.parent AND study=NEW.study AND day=NEW.day))
BEGIN SELECT RAISE(ABORT,'Invalid or duplicate context record'); END;
--> statement-breakpoint
CREATE UNIQUE INDEX hq_single_episode ON hq_context_log(json_extract(body,'$.anchorDay'))
WHERE study='hq-context-2' AND event='CROSSING';
