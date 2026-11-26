CREATE TABLE study_group_members (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
--> statement-breakpoint
CREATE INDEX study_group_members_user ON study_group_members (user_id);
--> statement-breakpoint
CREATE TABLE study_presence (
  user_id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT UNIQUE NOT NULL,
  alias TEXT NOT NULL,
  group_id TEXT,
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX study_presence_seen ON study_presence (seen_at);
