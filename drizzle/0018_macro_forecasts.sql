-- Append each day's two independent forecasts in the original immutable insert.
-- Pre-existing rows remain unmodified. The no-update/delete/replace triggers still apply.
ALTER TABLE intelligence_shadow_log ADD COLUMN macro_json TEXT CHECK(macro_json IS NULL OR json_valid(macro_json));
