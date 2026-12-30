CREATE TABLE `asset_valuations` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`value_cents` integer NOT NULL,
	`note` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_valuations_account_date` ON `asset_valuations` (`account_id`,`date`);--> statement-breakpoint
CREATE TABLE `goals` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`target_cents` integer NOT NULL,
	`target_date` text,
	`account_ids` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `security_allocations` (
	`security_id` text NOT NULL,
	`dimension` text NOT NULL,
	`key` text NOT NULL,
	`weight_bp` integer NOT NULL,
	PRIMARY KEY(`security_id`, `dimension`, `key`),
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE cascade
);
