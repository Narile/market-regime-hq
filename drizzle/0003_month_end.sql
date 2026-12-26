CREATE TABLE book45 (
 row_id INTEGER PRIMARY KEY AUTOINCREMENT,
 reading_date_et TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('base_me','extra_patient_me')),
 share_in_force_pct INTEGER CHECK(share_in_force_pct IN (0,50,100)),
 decision_date_et TEXT,
 next_decision_date_et TEXT,
 projected_share_pct INTEGER NOT NULL CHECK(projected_share_pct IN (0,50,100)),
 score_secondary INTEGER NOT NULL CHECK(score_secondary BETWEEN 0 AND 100),
 write_timestamp_utc TEXT NOT NULL,
 release_version TEXT NOT NULL,
 data_sources TEXT NOT NULL,
 correction_of_row_id INTEGER REFERENCES book45(row_id),
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 decision INTEGER NOT NULL CHECK(decision IN (0,1)),
 reason TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX original45 ON book45(reading_date_et,mode) WHERE correction_of_row_id IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX corrections45 ON book45(correction_of_row_id) WHERE correction_of_row_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX timeline45 ON book45(mode,reading_date_et DESC,row_id DESC);
--> statement-breakpoint
CREATE TRIGGER no_updates45 BEFORE UPDATE ON book45 BEGIN SELECT RAISE(ABORT,'Locked reading'); END;
--> statement-breakpoint
CREATE TRIGGER no_deletes45 BEFORE DELETE ON book45 BEGIN SELECT RAISE(ABORT,'Locked reading'); END;
--> statement-breakpoint
CREATE TRIGGER no_replace45 BEFORE INSERT ON book45 WHEN EXISTS(SELECT 1 FROM book45 WHERE row_id=NEW.row_id OR (reading_date_et=NEW.reading_date_et AND mode=NEW.mode AND correction_of_row_id IS NULL AND NEW.correction_of_row_id IS NULL) OR correction_of_row_id=NEW.correction_of_row_id) BEGIN SELECT RAISE(IGNORE); END;
--> statement-breakpoint
CREATE TRIGGER check_parent45 BEFORE INSERT ON book45 WHEN NEW.correction_of_row_id IS NOT NULL AND (NEW.reason IS NULL OR length(trim(NEW.reason))<3 OR NOT EXISTS(SELECT 1 FROM book45 WHERE row_id=NEW.correction_of_row_id AND reading_date_et=NEW.reading_date_et AND mode=NEW.mode AND decision=NEW.decision)) BEGIN SELECT RAISE(ABORT,'Invalid correction'); END;
--> statement-breakpoint
CREATE TABLE sync45 (id INTEGER PRIMARY KEY,started INTEGER NOT NULL,finished INTEGER NOT NULL,problem TEXT,intraday TEXT);
--> statement-breakpoint
CREATE TABLE check45 (id INTEGER PRIMARY KEY,started INTEGER NOT NULL,status TEXT);
