CREATE TABLE `fund_composition_weights` (
	`id` text PRIMARY KEY NOT NULL,
	`composition_id` text NOT NULL,
	`dimension` text NOT NULL,
	`key` text NOT NULL,
	`weight_ppm` integer NOT NULL,
	FOREIGN KEY (`composition_id`) REFERENCES `fund_compositions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `fund_composition_weights_composition_idx` ON `fund_composition_weights` (`composition_id`);--> statement-breakpoint
CREATE TABLE `fund_compositions` (
	`id` text PRIMARY KEY NOT NULL,
	`security_id` text NOT NULL,
	`provider` text NOT NULL,
	`as_of` text,
	`fetched_at` text,
	`last_error` text,
	`last_error_at` text,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fund_compositions_security_id_unique` ON `fund_compositions` (`security_id`);--> statement-breakpoint
CREATE TABLE `fund_holdings` (
	`id` text PRIMARY KEY NOT NULL,
	`composition_id` text NOT NULL,
	`name` text NOT NULL,
	`isin` text,
	`ticker` text,
	`weight_ppm` integer NOT NULL,
	FOREIGN KEY (`composition_id`) REFERENCES `fund_compositions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `fund_holdings_composition_idx` ON `fund_holdings` (`composition_id`);--> statement-breakpoint
ALTER TABLE `securities` ADD `index_key` text;