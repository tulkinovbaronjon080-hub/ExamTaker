CREATE TABLE `login_failures` (
	`login` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`first_at` integer NOT NULL,
	`locked_until` integer
);
--> statement-breakpoint
ALTER TABLE `attempts` ADD `left_count` integer;--> statement-breakpoint
ALTER TABLE `attempts` ADD `last_seen_at` integer;--> statement-breakpoint
ALTER TABLE `attempts` ADD `retake_allowed` integer;--> statement-breakpoint
ALTER TABLE `tests` ADD `max_attempts` integer;--> statement-breakpoint
ALTER TABLE `tests` ADD `opens_at` integer;--> statement-breakpoint
ALTER TABLE `tests` ADD `closes_at` integer;--> statement-breakpoint
ALTER TABLE `tests` ADD `access_code` text;--> statement-breakpoint
ALTER TABLE `tests` ADD `groups` text;--> statement-breakpoint
ALTER TABLE `tests` ADD `shuffle_options` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `group_name` text;--> statement-breakpoint
ALTER TABLE `users` ADD `session_id` text;