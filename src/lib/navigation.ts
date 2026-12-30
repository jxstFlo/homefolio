import type { IconName } from './components/ui/icons.ts';
import { t } from './i18n/navigation/index.ts';

export interface NavItem {
	href: string;
	readonly label: string;
	icon: IconName;
}

export const NEW_TRANSACTION_HREF = '/buchungen/neu';

/** The name is looked up when it is shown, so it follows the language of the app. */
const area = (href: string, name: keyof typeof t, icon: IconName): NavItem => ({
	href,
	icon,
	get label() {
		return t[name];
	}
});

/** All areas of the app – shown in the desktop sidebar in this order. */
export const mainNavigation: NavItem[] = [
	area('/', 'overview', 'home'),
	area('/buchungen', 'bookings', 'list'),
	area('/budgets', 'budgets', 'pie'),
	area('/dauerauftraege', 'standingOrders', 'repeat'),
	area('/konten', 'accounts', 'bank'),
	area('/depot', 'portfolio', 'trending'),
	area('/auswertungen', 'reports', 'bars'),
	area('/vermoegen', 'wealth', 'target'),
	area('/steuern', 'taxes', 'percent'),
	area('/kategorien', 'categories', 'tag'),
	area('/vorlagen', 'templates', 'star'),
	area('/empfaenger', 'payees', 'person'),
	area('/einstellungen', 'settings', 'settings')
];

/** "Mehr", the last tab on the phone. */
export const moreTab: NavItem = area('/mehr', 'more', 'more');

const MOBILE_PRIMARY = ['/', '/buchungen', '/konten'];

/** Mobile bottom bar: Übersicht · Buchungen · + · Konten · Mehr */
export const mobilePrimary: NavItem[] = mainNavigation.filter((item) =>
	MOBILE_PRIMARY.includes(item.href)
);

/** Everything that lives behind "Mehr" on the phone. */
export const mobileMore: NavItem[] = mainNavigation.filter(
	(item) => !MOBILE_PRIMARY.includes(item.href)
);

/** Do both addresses show exactly the same page (path and filters)? */
export function samePage(a: URL, b: URL): boolean {
	return a.pathname === b.pathname && a.search === b.search && !b.hash;
}

export function isActive(href: string, pathname: string): boolean {
	if (href === '/') return pathname === '/';
	return pathname === href || pathname.startsWith(href + '/');
}

export function isMoreActive(pathname: string): boolean {
	return pathname === '/mehr' || mobileMore.some((item) => isActive(item.href, pathname));
}
