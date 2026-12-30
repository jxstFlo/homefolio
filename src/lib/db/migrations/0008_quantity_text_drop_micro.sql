PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_asset_price_links` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`source` text NOT NULL,
	`security_id` text NOT NULL,
	`quantity` text NOT NULL,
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
INSERT INTO `__new_asset_price_links`("id", "account_id", "source", "security_id", "quantity", "unit", "price_unit", "fineness_e4", "premium_bp", "created_at", "updated_at") SELECT "id", "account_id", "source", "security_id", "quantity", "unit", "price_unit", "fineness_e4", "premium_bp", "created_at", "updated_at" FROM `asset_price_links`;--> statement-breakpoint
DROP TABLE `asset_price_links`;--> statement-breakpoint
ALTER TABLE `__new_asset_price_links` RENAME TO `asset_price_links`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `asset_price_links_account_id_unique` ON `asset_price_links` (`account_id`);--> statement-breakpoint
ALTER TABLE `trades` DROP COLUMN `quantity_micro`;