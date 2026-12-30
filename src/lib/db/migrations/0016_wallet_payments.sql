CREATE TABLE `wallet_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`paid_at` text,
	`amount_text` text NOT NULL,
	`amount_cents` integer,
	`card` text NOT NULL,
	`merchant` text NOT NULL,
	`issue` text,
	`dismissed_at` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `wallet_payments_merchant_idx` ON `wallet_payments` (`merchant`);--> statement-breakpoint
CREATE INDEX `wallet_payments_card_idx` ON `wallet_payments` (`card`);