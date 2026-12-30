import {
	check,
	customType,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	unique,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { cents, type Cents } from '../money/index.ts';
import { TAX_CLASSES } from '../domain/tax-rules.ts';
import { quantityFromText, quantityToText, type Quantity } from '../money/quantity.ts';
import { ASSET_UNITS, PRICE_SOURCES } from '../domain/asset-price.ts';

/**
 * Conventions:
 * - `id`: TEXT, UUID v7 (can be generated on the client)
 * - timestamps: ISO 8601 TEXT in UTC
 * - money: INTEGER cents, prices: INTEGER 1/10_000
 * - quantities: TEXT with an integer in 10^-18 (BigInt in the code, see money/quantity.ts)
 */

/** A quantity in 10^-18 as TEXT – exact for 18 decimals (Ether), read as BigInt. */
const quantityText = customType<{ data: Quantity; driverData: string }>({
	dataType: () => 'text',
	toDriver: (value) => quantityToText(value),
	fromDriver: (value) => quantityFromText(String(value))
});

export const users = sqliteTable('users', {
	id: text('id').primaryKey(),
	passwordHash: text('password_hash').notNull(),
	createdAt: text('created_at').notNull()
});

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		/** SHA-256 of the cookie token – the token itself is never stored. */
		tokenHash: text('token_hash').notNull().unique(),
		expiresAt: text('expires_at').notNull(),
		deviceLabel: text('device_label'),
		lastSeenAt: text('last_seen_at').notNull(),
		createdAt: text('created_at').notNull(),
		/**
		 * App lock: financial data is only served while this lies in the future. Set by Face ID
		 * or password on the lock screen, cleared when the app goes to the background.
		 */
		unlockedUntil: text('unlocked_until'),
		/** When the session was last unlocked (a fresh start of the app locks it again). */
		unlockedAt: text('unlocked_at')
	},
	(table) => [index('sessions_user_id_idx').on(table.userId)]
);

export const settings = sqliteTable('settings', {
	key: text('key').primaryKey(),
	/** JSON encoded value */
	value: text('value').notNull()
});

export const jobRuns = sqliteTable(
	'job_runs',
	{
		id: text('id').primaryKey(),
		job: text('job').notNull(),
		startedAt: text('started_at').notNull(),
		finishedAt: text('finished_at'),
		status: text('status', { enum: ['running', 'ok', 'error'] }).notNull(),
		message: text('message')
	},
	(table) => [index('job_runs_job_started_at_idx').on(table.job, table.startedAt)]
);

// ---------------------------------------------------------------------------
// Banks & accounts
// ---------------------------------------------------------------------------

export const ACCOUNT_TYPES = [
	'checking',
	'savings',
	'fixed_deposit',
	'credit_card',
	'cash',
	'brokerage',
	'crypto_wallet',
	'asset',
	'loan'
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const banks = sqliteTable('banks', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	short: text('short'),
	color: text('color'),
	sortOrder: integer('sort_order').notNull().default(0)
});

/**
 * Tax details of a bank from a year on, entered by the user. The Freistellungsauftrag stays valid
 * in later years until a new one is entered; the other income belongs to this year only.
 */
export const bankTaxYears = sqliteTable(
	'bank_tax_years',
	{
		id: text('id').primaryKey(),
		bankId: text('bank_id')
			.notNull()
			.references(() => banks.id, { onDelete: 'cascade' }),
		year: integer('year').notNull(),
		/** Freistellungsauftrag; null = unchanged since the year before. */
		allowanceCents: integer('allowance_cents').$type<Cents>(),
		/** Taxable income at this bank that is not booked in the app. */
		otherIncomeCents: integer('other_income_cents').$type<Cents>().notNull().default(cents(0)),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [unique('bank_tax_years_key').on(table.bankId, table.year)]
);

export const accounts = sqliteTable(
	'accounts',
	{
		id: text('id').primaryKey(),
		bankId: text('bank_id').references(() => banks.id),
		name: text('name').notNull(),
		type: text('type', { enum: ACCOUNT_TYPES }).notNull(),
		openingBalanceCents: integer('opening_balance_cents').$type<Cents>().notNull(),
		openingDate: text('opening_date').notNull(),
		includeInNetWorth: integer('include_in_net_worth', { mode: 'boolean' }).notNull().default(true),
		archivedAt: text('archived_at'),
		sortOrder: integer('sort_order').notNull().default(0),
		deletedAt: text('deleted_at'),
		/** Credit cards: day of the month on which the open amount is debited from another account. */
		settlementDay: integer('settlement_day'),
		settlementAccountId: text('settlement_account_id'),
		nextSettlementDate: text('next_settlement_date'),
		/** First day that has not been paid interest for yet (rates: see interestRates). */
		interestFrom: text('interest_from'),
		/** Fixed deposits: the day the term ends and the money is free again. */
		maturityDate: text('maturity_date')
	},
	(table) => [index('accounts_bank_id_idx').on(table.bankId)]
);

/**
 * Interest rates of savings accounts and fixed deposits, each from a day on. `validUntil` null =
 * normal rate until the next one; set = promotional rate that wins until that day (inclusive).
 */
export const interestRates = sqliteTable(
	'interest_rates',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id')
			.notNull()
			.references(() => accounts.id),
		validFrom: text('valid_from').notNull(),
		validUntil: text('valid_until'),
		/** Basis points per year (2,5 % = 250); 0 = no interest from this day on. */
		rateBp: integer('rate_bp').notNull(),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		index('interest_rates_account_idx').on(table.accountId, table.validFrom),
		uniqueIndex('interest_rates_normal_key')
			.on(table.accountId, table.validFrom)
			.where(sql`${table.validUntil} is null`)
	]
);

// ---------------------------------------------------------------------------
// Household book
// ---------------------------------------------------------------------------

export const CATEGORY_KINDS = ['income', 'expense', 'system'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const categories = sqliteTable(
	'categories',
	{
		id: text('id').primaryKey(),
		parentId: text('parent_id'),
		name: text('name').notNull(),
		/** Set while a category the app created still has its name, which then is translated. */
		defaultKey: text('default_key'),
		kind: text('kind', { enum: CATEGORY_KINDS }).notNull(),
		color: text('color').notNull(),
		icon: text('icon').notNull(),
		sortOrder: integer('sort_order').notNull().default(0),
		archivedAt: text('archived_at')
	},
	(table) => [index('categories_parent_id_idx').on(table.parentId)]
);

export const TRANSACTION_TYPES = ['expense', 'income', 'transfer', 'adjustment'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_SOURCES = ['manual', 'quick', 'offline', 'recurring', 'template'] as const;
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number];

export const INTERVALS = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type Interval = (typeof INTERVALS)[number];

export const recurring = sqliteTable('recurring', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	accountId: text('account_id')
		.notNull()
		.references(() => accounts.id),
	toAccountId: text('to_account_id').references(() => accounts.id),
	type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
	amountCents: integer('amount_cents').$type<Cents>().notNull(),
	categoryId: text('category_id').references(() => categories.id),
	payee: text('payee'),
	interval: text('interval', { enum: INTERVALS }).notNull(),
	dayOfMonth: integer('day_of_month'),
	startDate: text('start_date').notNull(),
	endDate: text('end_date'),
	nextDueDate: text('next_due_date').notNull(),
	isSubscription: integer('is_subscription', { mode: 'boolean' }).notNull().default(false),
	cancelByDate: text('cancel_by_date'),
	active: integer('active', { mode: 'boolean' }).notNull().default(true)
});

export const transactions = sqliteTable(
	'transactions',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id')
			.notNull()
			.references(() => accounts.id),
		date: text('date').notNull(),
		/** negative = money leaves the account, positive = money arrives */
		amountCents: integer('amount_cents').$type<Cents>().notNull(),
		type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
		categoryId: text('category_id').references(() => categories.id),
		payee: text('payee'),
		note: text('note'),
		transferGroupId: text('transfer_group_id'),
		recurringId: text('recurring_id').references(() => recurring.id),
		source: text('source', { enum: TRANSACTION_SOURCES }).notNull().default('manual'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull(),
		deletedAt: text('deleted_at')
	},
	(table) => [
		index('transactions_account_date_idx').on(table.accountId, table.date),
		index('transactions_category_date_idx').on(table.categoryId, table.date),
		index('transactions_payee_idx').on(table.payee),
		index('transactions_transfer_group_idx').on(table.transferGroupId),
		index('transactions_date_idx').on(table.date)
	]
);

export const transactionSplits = sqliteTable(
	'transaction_splits',
	{
		id: text('id').primaryKey(),
		transactionId: text('transaction_id')
			.notNull()
			.references(() => transactions.id, { onDelete: 'cascade' }),
		categoryId: text('category_id')
			.notNull()
			.references(() => categories.id),
		amountCents: integer('amount_cents').$type<Cents>().notNull(),
		note: text('note')
	},
	(table) => [index('transaction_splits_transaction_idx').on(table.transactionId)]
);

export const tags = sqliteTable('tags', {
	id: text('id').primaryKey(),
	name: text('name').notNull().unique(),
	color: text('color')
});

export const transactionTags = sqliteTable(
	'transaction_tags',
	{
		transactionId: text('transaction_id')
			.notNull()
			.references(() => transactions.id, { onDelete: 'cascade' }),
		tagId: text('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(table) => [primaryKey({ columns: [table.transactionId, table.tagId] })]
);

export const templates = sqliteTable('templates', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	accountId: text('account_id').references(() => accounts.id),
	categoryId: text('category_id').references(() => categories.id),
	amountCents: integer('amount_cents').$type<Cents>(),
	payee: text('payee'),
	type: text('type', { enum: ['expense', 'income'] }).notNull(),
	sortOrder: integer('sort_order').notNull().default(0),
	/** How often the template filled the booking form, and when last – for the order there. */
	useCount: integer('use_count').notNull().default(0),
	lastUsedAt: text('last_used_at')
});

export const pendingBookings = sqliteTable(
	'pending_bookings',
	{
		id: text('id').primaryKey(),
		recurringId: text('recurring_id').references(() => recurring.id, { onDelete: 'cascade' }),
		savingsPlanId: text('savings_plan_id'),
		dueDate: text('due_date').notNull(),
		/** JSON: what will be booked when the user confirms */
		payload: text('payload').notNull()
	},
	(table) => [
		unique('pending_recurring_due').on(table.recurringId, table.dueDate),
		unique('pending_plan_due').on(table.savingsPlanId, table.dueDate)
	]
);

export const budgets = sqliteTable('budgets', {
	id: text('id').primaryKey(),
	categoryId: text('category_id')
		.notNull()
		.unique()
		.references(() => categories.id),
	amountCents: integer('amount_cents').$type<Cents>().notNull(),
	rollover: integer('rollover', { mode: 'boolean' }).notNull().default(false),
	/** First month (`YYYY-MM`) the budget applies to – the starting point for carry-over. */
	startMonth: text('start_month').notNull()
});

export const budgetOverrides = sqliteTable(
	'budget_overrides',
	{
		id: text('id').primaryKey(),
		budgetId: text('budget_id')
			.notNull()
			.references(() => budgets.id, { onDelete: 'cascade' }),
		month: text('month').notNull(),
		amountCents: integer('amount_cents').$type<Cents>().notNull()
	},
	(table) => [unique('budget_overrides_budget_month').on(table.budgetId, table.month)]
);

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

export const SECURITY_KINDS = [
	'etf',
	'stock',
	'fund',
	'bond',
	'crypto',
	'commodity',
	'other'
] as const;
export type SecurityKind = (typeof SECURITY_KINDS)[number];

export const securities = sqliteTable('securities', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	isin: text('isin').unique(),
	symbol: text('symbol'),
	kind: text('kind', { enum: SECURITY_KINDS }).notNull(),
	currency: text('currency').notNull().default('EUR'),
	priceFetch: integer('price_fetch', { mode: 'boolean' }).notNull().default(true),
	/** Only a price source for a price-linked asset (metal, ticker) – not shown in the depot. */
	priceOnly: integer('price_only', { mode: 'boolean' }).notNull().default(false),
	/** Decimals allowed for quantities: 6 for shares, 8 for Bitcoin, up to 18 (Ether). */
	quantityDecimals: integer('quantity_decimals').notNull().default(6),
	/**
	 * Index whose bundled composition describes this fund (look-through), chosen by hand.
	 * null = recognised from name/ISIN; 'none' = no index.
	 */
	indexKey: text('index_key'),
	/** How gains are taxed (Aktienfonds, Mischfonds …), chosen by hand; null = suggested by the app. */
	taxClass: text('tax_class', { enum: TAX_CLASSES }),
	deletedAt: text('deleted_at')
});

export const prices = sqliteTable(
	'prices',
	{
		securityId: text('security_id')
			.notNull()
			.references(() => securities.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		/** Read and write prices only with `priceFromColumns` / `priceColumns` (money/price.ts). */
		closeE4: integer('close_e4').notNull(),
		/** Exact price in 10^-12; only set below 1 € when four decimals are not enough. */
		closeE12: integer('close_e12'),
		source: text('source', { enum: ['auto', 'manual'] }).notNull()
	},
	(table) => [primaryKey({ columns: [table.securityId, table.date] })]
);

export const fxRates = sqliteTable(
	'fx_rates',
	{
		date: text('date').notNull(),
		currency: text('currency').notNull(),
		/** 1 EUR = rate_e6 / 1_000_000 units of the currency */
		rateE6: integer('rate_e6').notNull()
	},
	(table) => [primaryKey({ columns: [table.date, table.currency] })]
);

export const savingsPlans = sqliteTable('savings_plans', {
	id: text('id').primaryKey(),
	accountId: text('account_id')
		.notNull()
		.references(() => accounts.id),
	securityId: text('security_id')
		.notNull()
		.references(() => securities.id),
	amountCents: integer('amount_cents').$type<Cents>().notNull(),
	interval: text('interval', { enum: INTERVALS }).notNull(),
	dayOfMonth: integer('day_of_month'),
	startDate: text('start_date').notNull(),
	endDate: text('end_date'),
	nextDueDate: text('next_due_date').notNull(),
	fundingAccountId: text('funding_account_id').references(() => accounts.id),
	active: integer('active', { mode: 'boolean' }).notNull().default(true)
});

/**
 * "From this day on it is 15,99 €": later amounts of a standing order or a savings plan. The
 * amount in `recurring`/`savings_plans` is the one before the first change; every run is booked
 * with the amount of its due date (see src/lib/domain/amount-changes.ts).
 */
export const amountChanges = sqliteTable(
	'amount_changes',
	{
		id: text('id').primaryKey(),
		recurringId: text('recurring_id').references(() => recurring.id, { onDelete: 'cascade' }),
		savingsPlanId: text('savings_plan_id').references(() => savingsPlans.id, {
			onDelete: 'cascade'
		}),
		/** First day with the new amount. */
		validFrom: text('valid_from').notNull(),
		amountCents: integer('amount_cents').$type<Cents>().notNull(),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		unique('amount_changes_recurring_day').on(table.recurringId, table.validFrom),
		unique('amount_changes_plan_day').on(table.savingsPlanId, table.validFrom),
		check(
			'amount_changes_one_owner',
			sql`(${table.recurringId} is null) <> (${table.savingsPlanId} is null)`
		)
	]
);

export const TRADE_TYPES = [
	'buy',
	'sell',
	'dividend',
	'fee',
	'tax',
	'split',
	'transfer_in',
	'transfer_out'
] as const;
export type TradeType = (typeof TRADE_TYPES)[number];

export const trades = sqliteTable(
	'trades',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id')
			.notNull()
			.references(() => accounts.id),
		securityId: text('security_id').references(() => securities.id),
		date: text('date').notNull(),
		type: text('type', { enum: TRADE_TYPES }).notNull(),
		quantity: quantityText('quantity'),
		/** Like `prices.close_e4` / `close_e12` */
		priceE4: integer('price_e4'),
		priceE12: integer('price_e12'),
		/** Total in EUR without fees and taxes */
		amountCents: integer('amount_cents').$type<Cents>().notNull(),
		feesCents: integer('fees_cents').$type<Cents>().notNull(),
		taxesCents: integer('taxes_cents').$type<Cents>().notNull(),
		splitRatio: text('split_ratio'),
		savingsPlanId: text('savings_plan_id').references(() => savingsPlans.id),
		cashTransactionId: text('cash_transaction_id').references(() => transactions.id),
		/** Both legs of a transfer between two wallets/depots share this id. */
		transferId: text('transfer_id'),
		note: text('note'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull(),
		deletedAt: text('deleted_at')
	},
	(table) => [
		index('trades_account_date_idx').on(table.accountId, table.date),
		index('trades_security_date_idx').on(table.securityId, table.date)
	]
);

/** Look-through dimensions; manual weights exist for each (before December 2026: region, sector). */
export const ALLOCATION_DIMENSIONS = [
	'region',
	'country',
	'sector',
	'currency',
	'asset_class'
] as const;
export type AllocationDimension = (typeof ALLOCATION_DIMENSIONS)[number];

export const securityAllocations = sqliteTable(
	'security_allocations',
	{
		securityId: text('security_id')
			.notNull()
			.references(() => securities.id, { onDelete: 'cascade' }),
		dimension: text('dimension', { enum: ALLOCATION_DIMENSIONS }).notNull(),
		key: text('key').notNull(),
		/** Share in basis points; all keys of one dimension add up to 10 000. */
		weightBp: integer('weight_bp').notNull()
	},
	(table) => [primaryKey({ columns: [table.securityId, table.dimension, table.key] })]
);

// ---------------------------------------------------------------------------
// Assets, loans and goals
// ---------------------------------------------------------------------------

export const assetValuations = sqliteTable(
	'asset_valuations',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		/** Signed like a balance: an asset is positive, the remaining debt of a loan negative. */
		valueCents: integer('value_cents').$type<Cents>().notNull(),
		note: text('note')
	},
	(table) => [unique('asset_valuations_account_date').on(table.accountId, table.date)]
);

/**
 * Asset linked to a price: the value follows a market price.
 * Value = quantity (in the unit of the price) × fineness × price in EUR × (1 + premium).
 */
export const assetPriceLinks = sqliteTable('asset_price_links', {
	id: text('id').primaryKey(),
	accountId: text('account_id')
		.notNull()
		.unique()
		.references(() => accounts.id, { onDelete: 'cascade' }),
	source: text('source', { enum: PRICE_SOURCES }).notNull(),
	securityId: text('security_id')
		.notNull()
		.references(() => securities.id),
	quantity: quantityText('quantity').notNull(),
	unit: text('unit', { enum: ASSET_UNITS }).notNull(),
	/** Unit the price refers to (metals: troy ounce). */
	priceUnit: text('price_unit', { enum: ASSET_UNITS }).notNull(),
	/** 999,9 ‰ = 9.999; NULL = not applicable. */
	finenessE4: integer('fineness_e4'),
	/** Premium (+) or discount (−) in basis points. */
	premiumBp: integer('premium_bp').notNull().default(0),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull()
});

/**
 * More or less of a price-linked asset from a day on (bought or sold). `asset_price_links.quantity`
 * is the quantity at the start; the one of a day is that plus every change up to the day.
 */
export const assetQuantityChanges = sqliteTable(
	'asset_quantity_changes',
	{
		id: text('id').primaryKey(),
		linkId: text('link_id')
			.notNull()
			.references(() => assetPriceLinks.id, { onDelete: 'cascade' }),
		/** First day with the new quantity. */
		date: text('date').notNull(),
		/** What was added (+) or taken away (−), in 10^-18 of `unit`. */
		quantity: quantityText('quantity').notNull(),
		unit: text('unit', { enum: ASSET_UNITS }).notNull(),
		note: text('note'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [index('asset_quantity_changes_link_date').on(table.linkId, table.date)]
);

export const goals = sqliteTable('goals', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	targetCents: integer('target_cents').$type<Cents>().notNull(),
	targetDate: text('target_date'),
	/** JSON array of account ids; NULL = the whole net worth. */
	accountIds: text('account_ids'),
	createdAt: text('created_at').notNull()
});

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export const snapshots = sqliteTable(
	'snapshots',
	{
		date: text('date').notNull(),
		accountId: text('account_id')
			.notNull()
			.references(() => accounts.id, { onDelete: 'cascade' }),
		valueCents: integer('value_cents').$type<Cents>().notNull(),
		/** Only for brokerage accounts: cost basis of the open positions */
		investedCents: integer('invested_cents').$type<Cents>()
	},
	(table) => [primaryKey({ columns: [table.date, table.accountId] })]
);

export const schema = {
	users,
	sessions,
	settings,
	jobRuns,
	banks,
	accounts,
	categories,
	recurring,
	transactions,
	transactionSplits,
	tags,
	transactionTags,
	templates,
	pendingBookings,
	budgets,
	budgetOverrides,
	securities,
	prices,
	fxRates,
	savingsPlans,
	amountChanges,
	trades,
	securityAllocations,
	assetValuations,
	goals,
	snapshots
};

// ---------------------------------------------------------------------------
// Passkeys, push notifications, shortcut access keys (added December 2026)
// ---------------------------------------------------------------------------

/** Passkeys (Face ID / Touch ID) for signing in without the password. */
export const passkeys = sqliteTable(
	'passkeys',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		/** Credential id from the authenticator, base64url. */
		credentialId: text('credential_id').notNull().unique(),
		/** COSE public key, base64url. */
		publicKey: text('public_key').notNull(),
		counter: integer('counter').notNull().default(0),
		/** JSON array of transports ("internal", "hybrid", …). */
		transports: text('transports'),
		deviceLabel: text('device_label'),
		createdAt: text('created_at').notNull(),
		lastUsedAt: text('last_used_at')
	},
	(table) => [index('passkeys_user_id_idx').on(table.userId)]
);

/** One-time challenges for passkey registration and sign-in (valid for 5 minutes). */
export const webauthnChallenges = sqliteTable('webauthn_challenges', {
	id: text('id').primaryKey(),
	challenge: text('challenge').notNull().unique(),
	kind: text('kind', { enum: ['register', 'login'] }).notNull(),
	expiresAt: text('expires_at').notNull(),
	createdAt: text('created_at').notNull()
});

/** Devices that receive push notifications (Web Push subscriptions). */
export const pushSubscriptions = sqliteTable('push_subscriptions', {
	id: text('id').primaryKey(),
	endpoint: text('endpoint').notNull().unique(),
	p256dh: text('p256dh').notNull(),
	auth: text('auth').notNull(),
	deviceLabel: text('device_label'),
	createdAt: text('created_at').notNull()
});

/** Notifications already sent – so the same warning is not sent twice. */
export const notificationLog = sqliteTable(
	'notification_log',
	{
		id: text('id').primaryKey(),
		kind: text('kind').notNull(),
		key: text('key').notNull(),
		sentAt: text('sent_at').notNull()
	},
	(table) => [unique('notification_log_kind_key').on(table.kind, table.key)]
);

/** Access keys for iOS Shortcuts (only the SHA-256 hash is stored). */
export const apiTokens = sqliteTable('api_tokens', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	tokenHash: text('token_hash').notNull().unique(),
	createdAt: text('created_at').notNull(),
	lastUsedAt: text('last_used_at')
});

/** Why the app asks before it books a payment with the phone. */
export const WALLET_ISSUES = ['amount', 'currency', 'date', 'card', 'double'] as const;
export type WalletIssue = (typeof WALLET_ISSUES)[number];

/**
 * Payments with the phone as the iPhone reported them. The id follows from the reported line, so
 * the same line never counts twice. The booking of a payment has the same id: no booking with this
 * id and not dismissed = the payment waits for the user.
 */
export const walletPayments = sqliteTable(
	'wallet_payments',
	{
		id: text('id').primaryKey(),
		/** `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`, clock of the iPhone; null = not readable */
		paidAt: text('paid_at'),
		amountText: text('amount_text').notNull(),
		amountCents: integer('amount_cents').$type<Cents>(),
		card: text('card').notNull(),
		merchant: text('merchant').notNull(),
		issue: text('issue', { enum: WALLET_ISSUES }),
		dismissedAt: text('dismissed_at'),
		createdAt: text('created_at').notNull()
	},
	(table) => [
		index('wallet_payments_merchant_idx').on(table.merchant),
		index('wallet_payments_card_idx').on(table.card)
	]
);

// ---------------------------------------------------------------------------
// ETF look-through: compositions published by the fund provider (added December 2026)
// ---------------------------------------------------------------------------

/** Latest composition of a fund as downloaded from its provider (one row per security). */
export const fundCompositions = sqliteTable('fund_compositions', {
	id: text('id').primaryKey(),
	securityId: text('security_id')
		.notNull()
		.unique()
		.references(() => securities.id, { onDelete: 'cascade' }),
	/** Adapter that delivered the data, e.g. `ishares`, `xtrackers`. */
	provider: text('provider').notNull(),
	/** Date of the data at the provider (YYYY-MM-DD); null while no download succeeded yet. */
	asOf: text('as_of'),
	fetchedAt: text('fetched_at'),
	/** Last failed attempt – the data above stays as it was. */
	lastError: text('last_error'),
	lastErrorAt: text('last_error_at')
});

/** Weights of a provider composition per dimension, in millionths (100 % = 1 000 000). */
export const fundCompositionWeights = sqliteTable(
	'fund_composition_weights',
	{
		id: text('id').primaryKey(),
		compositionId: text('composition_id')
			.notNull()
			.references(() => fundCompositions.id, { onDelete: 'cascade' }),
		dimension: text('dimension', { enum: ALLOCATION_DIMENSIONS }).notNull(),
		key: text('key').notNull(),
		weightPpm: integer('weight_ppm').notNull()
	},
	(table) => [index('fund_composition_weights_composition_idx').on(table.compositionId)]
);

/** Largest single holdings of a fund (at most 200), in millionths of the fund. */
export const fundHoldings = sqliteTable(
	'fund_holdings',
	{
		id: text('id').primaryKey(),
		compositionId: text('composition_id')
			.notNull()
			.references(() => fundCompositions.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		isin: text('isin'),
		ticker: text('ticker'),
		weightPpm: integer('weight_ppm').notNull()
	},
	(table) => [index('fund_holdings_composition_idx').on(table.compositionId)]
);
