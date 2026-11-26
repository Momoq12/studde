CREATE TABLE `tutor_bookings` (
  `id` TEXT PRIMARY KEY NOT NULL,
  `student_id` TEXT NOT NULL,
  `tutor_id` TEXT NOT NULL,
  `tutor_account` TEXT,
  `tutor_name` TEXT NOT NULL,
  `subject` TEXT NOT NULL,
  `starts_at` INTEGER NOT NULL,
  `minutes` INTEGER NOT NULL,
  `amount` INTEGER NOT NULL,
  `mode` TEXT NOT NULL CHECK (`mode` IN ('demo', 'sandbox', 'live')),
  `status` TEXT NOT NULL CHECK (`status` IN ('pending', 'confirmed', 'canceled', 'expired', 'refunded')),
  `meeting_label` TEXT NOT NULL,
  `meeting_url` TEXT,
  `created_at` INTEGER NOT NULL,
  `payment_id` TEXT UNIQUE,
  `payment_url` TEXT,
  `payment_expires_at` INTEGER,
  `transaction_id` TEXT UNIQUE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tutor_bookings_active_slot` ON `tutor_bookings` (`mode`, `tutor_id`, `starts_at`) WHERE `status` IN ('pending', 'confirmed');
--> statement-breakpoint
CREATE INDEX `tutor_bookings_student` ON `tutor_bookings` (`student_id`, `starts_at`);
--> statement-breakpoint
CREATE INDEX `tutor_bookings_teaching` ON `tutor_bookings` (`tutor_account`, `starts_at`);
