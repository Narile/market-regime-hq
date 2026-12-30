CREATE TABLE IF NOT EXISTS hq_capital_vintages (
  series TEXT NOT NULL CHECK (series IN ('TOTCI','DRTSCILM')),
  published_at TEXT NOT NULL,
  observed_day TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body) AND json_extract(body,'$.allocation_authority_pct') IS 0),
  PRIMARY KEY (series,published_at)
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS hq_capital_keep BEFORE UPDATE ON hq_capital_vintages BEGIN SELECT RAISE(ABORT,'immutable'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS hq_capital_retain BEFORE DELETE ON hq_capital_vintages BEGIN SELECT RAISE(ABORT,'immutable'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS hq_capital_unique BEFORE INSERT ON hq_capital_vintages WHEN EXISTS
 (SELECT 1 FROM hq_capital_vintages WHERE series=NEW.series AND published_at=NEW.published_at)
 BEGIN SELECT RAISE(IGNORE); END;
