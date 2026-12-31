-- A due job is distinct from an attempt, a consumed reservation and a signed receipt.
CREATE TABLE hq_due_jobs(day TEXT NOT NULL,job TEXT NOT NULL,due TEXT NOT NULL,claimed INTEGER,
  PRIMARY KEY(day,job));
--> statement-breakpoint
CREATE TABLE hq_delivery_trace(id INTEGER PRIMARY KEY,day TEXT NOT NULL,job TEXT NOT NULL,
  at INTEGER NOT NULL,phase TEXT NOT NULL,detail TEXT);
--> statement-breakpoint
CREATE TRIGGER hq_delivery_fixed BEFORE UPDATE ON hq_delivery_trace BEGIN SELECT RAISE(ABORT,'immutable attempt'); END;
--> statement-breakpoint
CREATE TRIGGER hq_delivery_retain BEFORE DELETE ON hq_delivery_trace BEGIN SELECT RAISE(ABORT,'immutable attempt'); END;
--> statement-breakpoint
CREATE TRIGGER hq_due_fixed BEFORE UPDATE ON hq_due_jobs WHEN OLD.claimed IS NOT NULL OR NEW.day<>OLD.day OR NEW.job<>OLD.job OR NEW.due<>OLD.due
BEGIN SELECT RAISE(ABORT,'immutable claim'); END;
--> statement-breakpoint
CREATE TRIGGER hq_due_retain BEFORE DELETE ON hq_due_jobs BEGIN SELECT RAISE(ABORT,'immutable due record'); END;
--> statement-breakpoint
INSERT INTO hq_due_jobs(day,job,due) VALUES
 ('2026-12-31','eod_close','16:15'),('2026-12-31','eod_verification','17:45'),('2026-12-31','correction_verification','20:15');
