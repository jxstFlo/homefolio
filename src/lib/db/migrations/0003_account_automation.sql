ALTER TABLE `accounts` ADD `settlement_day` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `settlement_account_id` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `next_settlement_date` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `interest_rate_bp` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `interest_from` text;