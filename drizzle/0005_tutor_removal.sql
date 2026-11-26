ALTER TABLE tutor_applications ADD COLUMN removed_at INTEGER;
--> statement-breakpoint
ALTER TABLE tutor_availability ADD COLUMN withdrawn_at INTEGER;
