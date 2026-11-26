CREATE TABLE `tutor_applications` (
  `id` TEXT PRIMARY KEY NOT NULL,
  `user_id` TEXT UNIQUE NOT NULL,
  `account_email` TEXT NOT NULL,
  `name` TEXT NOT NULL,
  `subject` TEXT NOT NULL,
  `bio` TEXT NOT NULL,
  `amount` INTEGER NOT NULL,
  `minutes` INTEGER NOT NULL,
  `status` TEXT NOT NULL CHECK (`status` IN ('submitted', 'approved', 'declined')),
  `updated_at` INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tutor_applications_status` ON `tutor_applications` (`status`, `updated_at`);
--> statement-breakpoint
CREATE TABLE `tutor_availability` (
  `id` TEXT PRIMARY KEY NOT NULL,
  `tutor_id` TEXT NOT NULL REFERENCES `tutor_applications` (`id`),
  `starts_at` INTEGER NOT NULL,
  `meeting_url` TEXT NOT NULL,
  UNIQUE (`tutor_id`, `starts_at`)
);
--> statement-breakpoint
ALTER TABLE `tutor_bookings` ADD COLUMN `payment_provider` TEXT NOT NULL DEFAULT 'khalti';
--> statement-breakpoint
ALTER TABLE `tutor_bookings` ADD COLUMN `payment_product_code` TEXT;
--> statement-breakpoint
ALTER TABLE `tutor_bookings` ADD COLUMN `payment_opened_at` INTEGER;
