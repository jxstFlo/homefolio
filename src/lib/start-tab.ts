import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';

/** Screens the app can open with (setting "Start-Tab"). */
export const START_TABS = [
	{
		value: '/',
		get label() {
			return navigationTexts.overview;
		}
	},
	{
		value: '/buchungen',
		get label() {
			return navigationTexts.bookings;
		}
	},
	{
		value: '/buchungen/neu',
		get label() {
			return navigationTexts.newBooking;
		}
	},
	{
		value: '/budgets',
		get label() {
			return navigationTexts.budgets;
		}
	},
	{
		value: '/konten',
		get label() {
			return navigationTexts.accounts;
		}
	},
	{
		value: '/depot',
		get label() {
			return navigationTexts.portfolio;
		}
	},
	{
		value: '/auswertungen',
		get label() {
			return navigationTexts.reports;
		}
	}
] as const;

export type StartTab = (typeof START_TABS)[number]['value'];

export const START_TAB_VALUES = START_TABS.map((tab) => tab.value) as [StartTab, ...StartTab[]];

export function isStartTab(value: unknown): value is StartTab {
	return typeof value === 'string' && (START_TAB_VALUES as string[]).includes(value);
}
