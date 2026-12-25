CREATE TABLE feedback (id TEXT PRIMARY KEY, received INTEGER NOT NULL, category TEXT NOT NULL, message TEXT NOT NULL, day TEXT NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL, simulation INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX by_time ON feedback(received);
--> statement-breakpoint
CREATE TABLE readings (seq INTEGER PRIMARY KEY AUTOINCREMENT, stamp INTEGER NOT NULL UNIQUE, day TEXT NOT NULL, locked INTEGER NOT NULL, snapshot TEXT NOT NULL, event TEXT);
--> statement-breakpoint
CREATE UNIQUE INDEX by_close ON readings(day) WHERE locked=1;
--> statement-breakpoint
CREATE TABLE refresh (id INTEGER PRIMARY KEY, started INTEGER NOT NULL, finished INTEGER NOT NULL, reason TEXT, macro TEXT, macro_date TEXT);
