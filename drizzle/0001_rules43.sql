CREATE TABLE readings43 (seq INTEGER PRIMARY KEY AUTOINCREMENT, stamp INTEGER NOT NULL UNIQUE, day TEXT NOT NULL, locked INTEGER NOT NULL, snapshot TEXT NOT NULL, event TEXT);
--> statement-breakpoint
CREATE UNIQUE INDEX by_close43 ON readings43(day) WHERE locked=1;
--> statement-breakpoint
CREATE TABLE refresh43 (id INTEGER PRIMARY KEY, started INTEGER NOT NULL, finished INTEGER NOT NULL, reason TEXT);
