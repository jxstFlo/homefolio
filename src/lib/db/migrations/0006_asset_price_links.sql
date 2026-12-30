CREATE TABLE `asset_price_links` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`source` text NOT NULL,
	`security_id` text NOT NULL,
	`quantity_micro` integer NOT NULL,
	`unit` text NOT NULL,
	`price_unit` text NOT NULL,
	`fineness_e4` integer,
	`premium_bp` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asset_price_links_account_id_unique` ON `asset_price_links` (`account_id`);--> statement-breakpoint
ALTER TABLE `securities` ADD `price_only` integer DEFAULT false NOT NULL;