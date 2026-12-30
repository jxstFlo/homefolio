ALTER TABLE `asset_price_links` ADD `quantity` text;--> statement-breakpoint
ALTER TABLE `securities` ADD `quantity_decimals` integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ADD `quantity` text;--> statement-breakpoint
ALTER TABLE `trades` ADD `transfer_id` text;--> statement-breakpoint
-- Quantities move from INTEGER 1/1.000.000 to TEXT 10^-18 (BigInt): exact, append 12 zeros.
UPDATE `trades` SET `quantity` = CASE
	WHEN `quantity_micro` IS NULL THEN NULL
	WHEN `quantity_micro` = 0 THEN '0'
	ELSE CAST(`quantity_micro` AS TEXT) || '000000000000'
END;--> statement-breakpoint
UPDATE `asset_price_links` SET `quantity` = CASE
	WHEN `quantity_micro` = 0 THEN '0'
	ELSE CAST(`quantity_micro` AS TEXT) || '000000000000'
END;--> statement-breakpoint
-- Crypto may now have 8 decimals (more than before – nothing is lost).
UPDATE `securities` SET `quantity_decimals` = 8 WHERE `kind` = 'crypto';
