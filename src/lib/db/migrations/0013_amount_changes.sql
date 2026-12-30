CREATE TABLE `amount_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`recurring_id` text,
	`savings_plan_id` text,
	`valid_from` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`recurring_id`) REFERENCES `recurring`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`savings_plan_id`) REFERENCES `savings_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "amount_changes_one_owner" CHECK(("amount_changes"."recurring_id" is null) <> ("amount_changes"."savings_plan_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `amount_changes_recurring_day` ON `amount_changes` (`recurring_id`,`valid_from`);--> statement-breakpoint
CREATE UNIQUE INDEX `amount_changes_plan_day` ON `amount_changes` (`savings_plan_id`,`valid_from`);