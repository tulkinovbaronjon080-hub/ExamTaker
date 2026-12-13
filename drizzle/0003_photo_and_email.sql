CREATE TABLE `attempt_photos` (
	`attempt_id` integer PRIMARY KEY NOT NULL,
	`jpeg` text NOT NULL,
	`taken_at` integer NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `attempts` ADD `emailed` text;--> statement-breakpoint
ALTER TABLE `tests` ADD `require_photo` integer;