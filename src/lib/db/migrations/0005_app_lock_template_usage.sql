ALTER TABLE `sessions` ADD `unlocked_until` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `unlocked_at` text;--> statement-breakpoint
ALTER TABLE `templates` ADD `use_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `templates` ADD `last_used_at` text;