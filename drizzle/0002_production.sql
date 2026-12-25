CREATE VIEW regime_ledger AS SELECT
  day AS date,
  json_extract(snapshot,'$.inputs.spy') AS spy_close,
  json_extract(snapshot,'$.inputs.sma') AS sma200,
  json_extract(snapshot,'$.inputs.epPct') AS ep_pct_126d,
  json_extract(snapshot,'$.inputs.hyg') AS hyg_63d_tr,
  json_extract(snapshot,'$.inputs.lqd') AS lqd_63d_tr,
  json_extract(snapshot,'$.result.credit_spread') AS credit_spread,
  json_extract(snapshot,'$.inputs.y10') AS tnx_yield,
  json_extract(snapshot,'$.inputs.t65') AS t65_range_pct,
  json_extract(snapshot,'$.inputs.t18') AS t18_active,
  json_extract(snapshot,'$.inputs.t62') AS t62_h1_active,
  json_extract(snapshot,'$.inputs.vm') AS t11_state,
  json_extract(snapshot,'$.inputs.t63') AS t63_pct,
  json_extract(snapshot,'$.inputs.vt') AS t74_state,
  json_extract(snapshot,'$.inputs.t02') AS t02_28d_ret,
  json_extract(snapshot,'$.result.score') AS composite_score,
  json_extract(snapshot,'$.result.stance') AS regime_stance
FROM readings43 WHERE locked=1;
--> statement-breakpoint
CREATE TRIGGER freeze_update43 BEFORE UPDATE ON readings43 WHEN OLD.locked=1 OR NEW.locked=1 BEGIN SELECT RAISE(ABORT,'Immutable close'); END;
--> statement-breakpoint
CREATE TRIGGER freeze_delete43 BEFORE DELETE ON readings43 WHEN OLD.locked=1 BEGIN SELECT RAISE(ABORT,'Immutable close'); END;
--> statement-breakpoint
CREATE TRIGGER freeze_insert43 BEFORE INSERT ON readings43 WHEN EXISTS(SELECT 1 FROM readings43 WHERE locked=1 AND (day=NEW.day OR seq=NEW.seq OR stamp=NEW.stamp)) BEGIN SELECT RAISE(IGNORE); END;
--> statement-breakpoint
CREATE INDEX confirmed43 ON readings43(locked,seq);
--> statement-breakpoint
CREATE TABLE notices43 (id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, stamp INTEGER NOT NULL, body TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX notices_by_time43 ON notices43(stamp);
--> statement-breakpoint
CREATE TABLE dispatch43 (notice INTEGER NOT NULL, channel TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL, due INTEGER NOT NULL, PRIMARY KEY(notice,channel));
--> statement-breakpoint
CREATE TABLE source_check43(id INTEGER PRIMARY KEY, started INTEGER, status TEXT);
