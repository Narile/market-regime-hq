-- Research events have no foreign keys into, or write paths to, either allocation book.
CREATE TABLE hedge_forecast_log (
  month_end TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('freeze','outcome','outcome_pending')),
  recorded_at_utc TEXT NOT NULL,
  model_version TEXT NOT NULL,
  allocation_authority_pct INTEGER NOT NULL DEFAULT 0 CHECK(allocation_authority_pct=0),
  payload TEXT NOT NULL CHECK(json_valid(payload) AND
    json_extract(payload,'$.allocation_authority_pct') IS 0 AND
    json_extract(payload,'$.month_end') IS month_end AND
    json_extract(payload,'$.event') IS event),
  PRIMARY KEY(month_end,event)
) WITHOUT ROWID;
CREATE TRIGGER hedge_no_update BEFORE UPDATE ON hedge_forecast_log
BEGIN SELECT RAISE(ABORT,'Immutable hedge event'); END;
CREATE TRIGGER hedge_no_delete BEFORE DELETE ON hedge_forecast_log
BEGIN SELECT RAISE(ABORT,'Immutable hedge event'); END;
CREATE TRIGGER hedge_no_replace BEFORE INSERT ON hedge_forecast_log
WHEN EXISTS (SELECT 1 FROM hedge_forecast_log WHERE month_end=NEW.month_end AND event=NEW.event)
BEGIN SELECT RAISE(ABORT,'Hedge event already exists'); END;
CREATE TRIGGER hedge_requires_freeze BEFORE INSERT ON hedge_forecast_log
WHEN NEW.event!='freeze' AND NOT EXISTS (
  SELECT 1 FROM hedge_forecast_log WHERE month_end=NEW.month_end AND event='freeze'
)
BEGIN SELECT RAISE(ABORT,'Missing hedge freeze'); END;
