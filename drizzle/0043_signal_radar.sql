-- Research only. Application writers append at most one edition per session.
CREATE TABLE hq_signal_configs (
  effective_day TEXT PRIMARY KEY,
  body TEXT NOT NULL CHECK (json_valid(body))
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE hq_signal_radar (
  day TEXT PRIMARY KEY,
  seal TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body) AND json_extract(body,'$.day')=day)
) WITHOUT ROWID;
