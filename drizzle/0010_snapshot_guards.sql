-- This migration never updates a ledger record.
ALTER TABLE sync45 ADD COLUMN stale_series TEXT;

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS policy482 (
  id INTEGER PRIMARY KEY CHECK (id=1),
  mode TEXT NOT NULL CHECK (mode IN ('base_me','extra_patient_me')),
  changed_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO policy482 VALUES(1,'base_me',0);

-- A correction to a display is an annotation on the original seal, never a trade.
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS display_notes482 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_type TEXT NOT NULL DEFAULT 'correction' CHECK (entry_type='correction'),
  original_sha256 TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 220),
  recorded_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes482_anchor BEFORE INSERT ON display_notes482
WHEN NOT EXISTS (SELECT 1 FROM journal465 WHERE row_sha256=NEW.original_sha256) OR EXISTS (SELECT 1 FROM display_notes482 WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'Missing original settlement'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes482_no_update BEFORE UPDATE ON display_notes482
BEGIN SELECT RAISE(ABORT,'Append only'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS notes482_no_delete BEFORE DELETE ON display_notes482
BEGIN SELECT RAISE(ABORT,'Append only'); END;

-- The observation watermark is advanced in the same transaction as the cache
-- and lock writes. A late worker cannot win a race with a newer observation.
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS feed_clock482 (
  ticker TEXT PRIMARY KEY,
  observed INTEGER NOT NULL,
  fetched INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS feed_clock482_forward BEFORE UPDATE ON feed_clock482
WHEN NEW.observed < OLD.observed OR NEW.fetched < OLD.fetched
BEGIN SELECT RAISE(ABORT,'Observation timestamp rollback'); END;
