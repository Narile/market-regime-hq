-- First-print metadata is written atomically with the existing immutable shadow record.
ALTER TABLE intelligence_shadow_log ADD COLUMN raw_features TEXT CHECK(raw_features IS NULL OR json_valid(raw_features));
ALTER TABLE intelligence_shadow_log ADD COLUMN data_vintage TEXT CHECK(data_vintage IS NULL OR json_valid(data_vintage));
ALTER TABLE intelligence_shadow_log ADD COLUMN app_version TEXT;
ALTER TABLE intelligence_shadow_log ADD COLUMN frozen_forecasts TEXT CHECK(frozen_forecasts IS NULL OR json_valid(frozen_forecasts));
CREATE TABLE attention_outcomes (
 forecast_date TEXT NOT NULL REFERENCES intelligence_shadow_log(market_date),
 horizon INTEGER NOT NULL CHECK(horizon IN (21,63)),
 through_date TEXT NOT NULL CHECK(through_date>forecast_date),
 observed_utc TEXT NOT NULL,
 outcome TEXT NOT NULL CHECK(json_valid(outcome)),
 PRIMARY KEY(forecast_date,horizon)
);
CREATE TRIGGER outcomes_no_update BEFORE UPDATE ON attention_outcomes
BEGIN SELECT RAISE(ABORT,'Append-only outcomes'); END;
CREATE TRIGGER outcomes_no_delete BEFORE DELETE ON attention_outcomes
BEGIN SELECT RAISE(ABORT,'Append-only outcomes'); END;
CREATE TRIGGER outcomes_no_replace BEFORE INSERT ON attention_outcomes
WHEN EXISTS(SELECT 1 FROM attention_outcomes WHERE forecast_date=NEW.forecast_date AND horizon=NEW.horizon)
BEGIN SELECT RAISE(ABORT,'Outcome already recorded'); END;
