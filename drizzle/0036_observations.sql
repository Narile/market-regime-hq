-- Supplemental evidence never grants a decision or retrospective eligibility.
CREATE TABLE hq_field_manifest (
 day TEXT NOT NULL, revision TEXT PRIMARY KEY, recorded TEXT NOT NULL,
 body TEXT NOT NULL CHECK(json_valid(body)), UNIQUE(day,recorded,revision)
);
--> statement-breakpoint
CREATE TABLE hq_leg_attempts (
 day TEXT NOT NULL, slot INTEGER NOT NULL, provider TEXT NOT NULL,
 symbol TEXT NOT NULL, attempt INTEGER NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)),
 PRIMARY KEY(day,slot,provider,symbol,attempt)
);
--> statement-breakpoint
CREATE TABLE hq_vendor_usage (
 hour TEXT NOT NULL, vendor TEXT NOT NULL, requests INTEGER NOT NULL, bytes INTEGER NOT NULL, unmeasured INTEGER NOT NULL,
 PRIMARY KEY(hour,vendor)
);
--> statement-breakpoint
CREATE TRIGGER hq_fields_immutable BEFORE UPDATE ON hq_field_manifest BEGIN SELECT RAISE(ABORT,'immutable observation'); END;
--> statement-breakpoint
CREATE TRIGGER hq_fields_retained BEFORE DELETE ON hq_field_manifest BEGIN SELECT RAISE(ABORT,'immutable observation'); END;
--> statement-breakpoint
CREATE TRIGGER hq_leg_immutable BEFORE UPDATE ON hq_leg_attempts BEGIN SELECT RAISE(ABORT,'immutable attempt'); END;
--> statement-breakpoint
CREATE TRIGGER hq_leg_retained BEFORE DELETE ON hq_leg_attempts BEGIN SELECT RAISE(ABORT,'immutable attempt'); END;
