-- Optional normalized readings, isolated from the settlement and receipt tables.
CREATE TABLE IF NOT EXISTS intelligence_daily (
 day TEXT PRIMARY KEY,
 revision INTEGER NOT NULL,
 spy REAL NOT NULL CHECK(spy>0),
 rv REAL,
 record TEXT NOT NULL CHECK(json_valid(record))
);
CREATE TABLE IF NOT EXISTS intelligence_shadow_log (
 market_date TEXT PRIMARY KEY CHECK(market_date>='2027-01-01'),
 logged_at_utc TEXT NOT NULL,
 attention_level TEXT NOT NULL CHECK(attention_level IN ('Routine','Monitor','Elevated','Critical')),
 cluster_a INTEGER CHECK(cluster_a IN (0,1)),
 cluster_b INTEGER CHECK(cluster_b IN (0,1)),
 cluster_c INTEGER CHECK(cluster_c IN (0,1)),
 cluster_d INTEGER CHECK(cluster_d IN (0,1)),
 joint_state TEXT NOT NULL,
 dfii10_badge TEXT NOT NULL,
 allocation_authority_pct INTEGER NOT NULL DEFAULT 0 CHECK(allocation_authority_pct=0)
);
CREATE TRIGGER IF NOT EXISTS intelligence_no_update BEFORE UPDATE ON intelligence_shadow_log
BEGIN SELECT RAISE(ABORT,'Append-only shadow history'); END;
CREATE TRIGGER IF NOT EXISTS intelligence_no_delete BEFORE DELETE ON intelligence_shadow_log
BEGIN SELECT RAISE(ABORT,'Append-only shadow history'); END;
CREATE TRIGGER IF NOT EXISTS intelligence_no_replace BEFORE INSERT ON intelligence_shadow_log
WHEN EXISTS(SELECT 1 FROM intelligence_shadow_log WHERE market_date=NEW.market_date)
BEGIN SELECT RAISE(ABORT,'Daily shadow reading already recorded'); END;
