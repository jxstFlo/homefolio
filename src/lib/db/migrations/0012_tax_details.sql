CREATE TABLE `bank_tax_years` (
	`id` text PRIMARY KEY NOT NULL,
	`bank_id` text NOT NULL,
	`year` integer NOT NULL,
	`allowance_cents` integer,
	`other_income_cents` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_tax_years_key` ON `bank_tax_years` (`bank_id`,`year`);--> statement-breakpoint
ALTER TABLE `securities` ADD `tax_class` text;