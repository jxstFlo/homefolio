CREATE TABLE `asset_quantity_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`link_id` text NOT NULL,
	`date` text NOT NULL,
	`quantity` text NOT NULL,
	`unit` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`link_id`) REFERENCES `asset_price_links`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `asset_quantity_changes_link_date` ON `asset_quantity_changes` (`link_id`,`date`);