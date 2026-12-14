ALTER TABLE `tests` ADD `subject` text;--> statement-breakpoint
ALTER TABLE `users` ADD `subjects` text;--> statement-breakpoint
UPDATE `tests` SET `subject` = CASE json_extract(`content`, '$.format') WHEN 'general' THEN 'General English' WHEN 'academic' THEN 'Academic English' ELSE 'IELTS' END WHERE `subject` IS NULL;
