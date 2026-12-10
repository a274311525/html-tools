CREATE TABLE families (id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_hash TEXT NOT NULL UNIQUE, timezone TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE members (user_id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','member')));
--> statement-breakpoint
CREATE INDEX members_family ON members(family_id);
--> statement-breakpoint
CREATE TABLE entries (id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id), kind TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL, at INTEGER, all_day INTEGER NOT NULL, minutes INTEGER NOT NULL, repeat TEXT NOT NULL, lead INTEGER NOT NULL, assignee TEXT NOT NULL, status TEXT NOT NULL, author TEXT NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE INDEX entries_family ON entries(family_id, at);
--> statement-breakpoint
CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES members(user_id), subscription TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE deliveries (entry_id TEXT NOT NULL, occurrence INTEGER NOT NULL, endpoint TEXT NOT NULL, state TEXT NOT NULL, claimed_at INTEGER NOT NULL, PRIMARY KEY(entry_id, occurrence, endpoint));
