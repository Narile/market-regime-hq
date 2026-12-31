-- Effective only for newly observed sessions. No historic evidence is updated.
CREATE TABLE hq_closing_policy(
 id INTEGER PRIMARY KEY CHECK(id=1),
 effective TEXT NOT NULL CHECK(effective='2026-12-31'),
 policy TEXT NOT NULL CHECK(policy='tiingo_primary_15_v1'),
 tolerance_bps INTEGER NOT NULL CHECK(tolerance_bps=15)
);
--> statement-breakpoint
INSERT INTO hq_closing_policy VALUES(1,'2026-12-31','tiingo_primary_15_v1',15);
--> statement-breakpoint
CREATE TRIGGER policy_no_update BEFORE UPDATE ON hq_closing_policy BEGIN SELECT RAISE(ABORT,'Immutable closing policy'); END;
--> statement-breakpoint
CREATE TRIGGER policy_no_delete BEFORE DELETE ON hq_closing_policy BEGIN SELECT RAISE(ABORT,'Immutable closing policy'); END;
