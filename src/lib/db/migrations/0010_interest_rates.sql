CREATE TABLE `interest_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`valid_from` text NOT NULL,
	`valid_until` text,
	`rate_bp` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `interest_rates_account_idx` ON `interest_rates` (`account_id`,`valid_from`);--> statement-breakpoint
CREATE UNIQUE INDEX `interest_rates_normal_key` ON `interest_rates` (`account_id`,`valid_from`) WHERE "interest_rates"."valid_until" is null;--> statement-breakpoint
ALTER TABLE `accounts` ADD `maturity_date` text;--> statement-breakpoint
-- The one rate of an account becomes its first entry in the list (UUID v7: 48 bit time, then random).
-- It applies from the first period the app has paid interest for; without a payout from the day
-- it was entered (interest_from).
INSERT INTO `interest_rates` (`id`, `account_id`, `valid_from`, `valid_until`, `rate_bp`, `created_at`, `updated_at`)
SELECT
	lower(
		substr(printf('%012x', unixepoch() * 1000), 1, 8) || '-' ||
		substr(printf('%012x', unixepoch() * 1000), 9, 4) || '-7' ||
		substr(hex(randomblob(2)), 2, 3) || '-' ||
		substr('89ab', 1 + (abs(random()) % 4), 1) ||
		substr(hex(randomblob(2)), 2, 3) || '-' ||
		hex(randomblob(6))
	),
	a.`id`,
	min(
		a.`interest_from`,
		coalesce(
			(
				SELECT max(
					a.`opening_date`,
					date(min(t.`date`), CASE a.`type` WHEN 'savings' THEN '-1 month' ELSE '-1 year' END)
				)
				FROM `transactions` t
				WHERE t.`account_id` = a.`id`
					AND t.`type` = 'income'
					AND t.`source` = 'recurring'
					AND t.`recurring_id` IS NULL
			),
			a.`interest_from`
		)
	),
	NULL,
	a.`interest_rate_bp`,
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `accounts` a
WHERE a.`interest_rate_bp` IS NOT NULL AND a.`interest_from` IS NOT NULL;
