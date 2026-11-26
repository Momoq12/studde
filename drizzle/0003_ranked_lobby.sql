CREATE TABLE ranked_members (
  user_id TEXT PRIMARY KEY NOT NULL,
  alias TEXT NOT NULL UNIQUE,
  joined_at INTEGER NOT NULL,
  listed INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE ranked_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES ranked_members(user_id),
  started_at INTEGER NOT NULL,
  deadline INTEGER NOT NULL CHECK (deadline > started_at),
  stopped_at INTEGER CHECK (stopped_at BETWEEN started_at AND deadline)
);
--> statement-breakpoint
CREATE UNIQUE INDEX ranked_sessions_open ON ranked_sessions (user_id) WHERE stopped_at IS NULL;
