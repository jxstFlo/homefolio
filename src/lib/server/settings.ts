import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '#lib/db/client.ts';
import { settings } from '#lib/db/schema.ts';
import { APP_ICONS, DEFAULT_APP_ICON, type AppIcon } from '#lib/app-icon.ts';
import { DEFAULT_LANGUAGE, LANGUAGES, type Language } from '#lib/i18n/language.ts';
import { LOCK_AFTER_VALUES, type LockAfter } from '#lib/app-lock.ts';
import { CHURCH_RATES, type ChurchRate } from '#lib/domain/tax-rules.ts';
import { HOME_BLOCKS, type HomeLayout } from '#lib/domain/home-layout.ts';
import { ACCENT_PATTERN } from '#lib/ui/accent.ts';
import { START_TAB_VALUES, type StartTab } from '#lib/start-tab.ts';

export const themeSchema = z.enum(['auto', 'light', 'dark']);
export type Theme = z.infer<typeof themeSchema>;

const rebalancingSchema = z.object({
	/** Goal in basis points; 0 = should be sold off. Securities without a goal are not listed. */
	targets: z.array(
		z.object({ securityId: z.string(), targetBp: z.number().int().min(0).max(10_000) })
	),
	/** Deviations up to this many basis points are fine. */
	toleranceBp: z.number().int().min(0).max(10_000),
	/** Smaller purchases and sales are not suggested. */
	minOrderCents: z.number().int().min(0),
	/** Suggest whole units only (crypto always has fractions). */
	wholeUnits: z.boolean()
});
export type RebalancingSettings = z.infer<typeof rebalancingSchema>;

/** All settings with their validation and default value. */
const definitions = {
	theme: { schema: themeSchema, fallback: 'auto' },
	/** Language of the app on all devices, also of its notifications. */
	language: { schema: z.enum(LANGUAGES), fallback: DEFAULT_LANGUAGE },
	/** The categories created by the app are marked (services/categories.ts); needed once only. */
	default_categories_marked: { schema: z.boolean(), fallback: false },
	/** Accent colour of the app as #rrggbb; null = the blue of the design system. */
	accent_color: { schema: z.string().regex(ACCENT_PATTERN).nullable(), fallback: null },
	/** Icon of the app: home screen, browser tab, sidebar and login. */
	app_icon: { schema: z.enum(APP_ICONS), fallback: DEFAULT_APP_ICON },
	/** Screen the app opens with (when it starts, not on every tap on "Übersicht"). */
	start_tab: { schema: z.enum(START_TAB_VALUES), fallback: '/' },
	/** Overview: order of its parts and which of them are hidden (src/lib/domain/home-layout.ts). */
	home_layout: {
		schema: z.object({ order: z.array(z.string()), hidden: z.array(z.string()) }),
		fallback: { order: [...HOME_BLOCKS], hidden: [] }
	},
	/** Budgets shown as rings on the overview (ids); null = the first five. */
	home_budgets: { schema: z.array(z.string()).nullable(), fallback: null },
	/** App lock: after how long in the background Face ID is needed again (default: at once). */
	lock_after: { schema: z.enum(LOCK_AFTER_VALUES), fallback: 'sofort' },
	/** The app always opens in privacy mode; showing the amounts takes Face ID or the password. */
	open_private: { schema: z.boolean(), fallback: true },
	/** Position of the group "Ohne Bank" among the banks (same scale as banks.sort_order; null = last). */
	no_bank_sort_order: { schema: z.number().int().nullable(), fallback: null },
	/** Account that is preselected in the quick entry. */
	default_account_id: { schema: z.string().nullable(), fallback: null },
	/** Rebalancing calculator: goals per security and the rules for suggestions. */
	rebalancing: {
		schema: rebalancingSchema,
		fallback: { targets: [], toleranceBp: 300, minOrderCents: 2_500, wholeUnits: false }
	},
	/** Book standing orders and savings plans automatically (true) or ask first (false). */
	recurring_auto_book: { schema: z.boolean(), fallback: true },
	/** Fetch public market prices and ECB exchange rates once a day. */
	price_fetch_enabled: { schema: z.boolean(), fallback: true },
	/** Download the published holdings of your ETFs from the fund providers (only the ISIN is sent). */
	fund_data_enabled: { schema: z.boolean(), fallback: false },
	/** Push notification when a budget reaches 80 % / 100 %. */
	push_budget_enabled: { schema: z.boolean(), fallback: true },
	/** Push notification about standing orders that are due (booked or waiting). */
	push_recurring_enabled: { schema: z.boolean(), fallback: true },
	/** Push notification before a promotional interest rate or a fixed deposit ends. */
	push_interest_enabled: { schema: z.boolean(), fallback: true },
	/** Category of the interest once it no longer has its first name "Zinsen" (null = by name). */
	interest_category_id: { schema: z.string().nullable(), fallback: null },
	/** Church tax in percent of the income tax (0 = none), for the tax estimate. */
	tax_church_rate: { schema: z.literal(CHURCH_RATES), fallback: 0 },
	/** Basiszins by year in basis points, entered by hand until an update of the app brings it. */
	tax_base_rates: {
		schema: z.record(z.string().regex(/^\d{4}$/), z.number().int().min(-1_000).max(2_000)),
		fallback: {}
	},
	/** Remind once a month to download a copy of the backup. */
	backup_copy_reminder: { schema: z.boolean(), fallback: true },
	/** When a copy was last downloaded (ISO timestamp). */
	backup_copy_at: { schema: z.iso.datetime().nullable(), fallback: null },
	/** When the reminder was last put off with "Später" (ISO timestamp). */
	backup_copy_snoozed_at: { schema: z.iso.datetime().nullable(), fallback: null },
	/** Key pair of this server for Web Push (VAPID), created on first use. Never exported. */
	vapid_keys: {
		schema: z.object({ publicKey: z.string(), privateKey: z.string() }).nullable(),
		fallback: null
	}
} satisfies { [key: string]: { schema: z.ZodType; fallback: unknown } };

export interface SettingValues {
	theme: Theme;
	language: Language;
	accent_color: string | null;
	app_icon: AppIcon;
	start_tab: StartTab;
	home_layout: HomeLayout;
	home_budgets: string[] | null;
	lock_after: LockAfter;
	open_private: boolean;
	no_bank_sort_order: number | null;
	default_account_id: string | null;
	rebalancing: RebalancingSettings;
	recurring_auto_book: boolean;
	price_fetch_enabled: boolean;
	fund_data_enabled: boolean;
	push_budget_enabled: boolean;
	push_recurring_enabled: boolean;
	push_interest_enabled: boolean;
	default_categories_marked: boolean;
	interest_category_id: string | null;
	tax_church_rate: ChurchRate;
	tax_base_rates: Record<string, number>;
	backup_copy_reminder: boolean;
	backup_copy_at: string | null;
	backup_copy_snoozed_at: string | null;
	vapid_keys: { publicKey: string; privateKey: string } | null;
}
type SettingKey = keyof SettingValues;

export function getSetting<K extends SettingKey>(db: Db, key: K): SettingValues[K] {
	const fallback = definitions[key].fallback as SettingValues[K];
	const row = db.select().from(settings).where(eq(settings.key, key)).get();
	if (!row) return fallback;
	try {
		const parsed = definitions[key].schema.safeParse(JSON.parse(row.value));
		return parsed.success ? (parsed.data as SettingValues[K]) : fallback;
	} catch {
		return fallback;
	}
}

export function setSetting<K extends SettingKey>(db: Db, key: K, value: SettingValues[K]): void {
	const json = JSON.stringify(definitions[key].schema.parse(value));
	db.insert(settings)
		.values({ key, value: json })
		.onConflictDoUpdate({ target: settings.key, set: { value: json } })
		.run();
}
