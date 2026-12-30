import { t } from '#lib/i18n/appearance/index.ts';

/**
 * The app icons to choose from in the settings. To replace a drawing, change its file in
 * src/lib/assets/app-icons/, raise ICON_VERSION and run `node scripts/generate-icons.mjs`.
 */
export const APP_ICONS = ['glas', 'schriftzug', 'euro'] as const;
export type AppIcon = (typeof APP_ICONS)[number];

export const DEFAULT_APP_ICON: AppIcon = 'glas';

export const APP_ICON_LABELS: Record<AppIcon, string> = {
	get glas() {
		return t.iconGlass;
	},
	get schriftzug() {
		return t.iconLettering;
	},
	get euro() {
		return t.iconEuro;
	}
};

/**
 * Part of every icon address. Raise it when a drawing changes: with the old address a device
 * could show the old picture from its cache, even after the app is added again.
 */
export const ICON_VERSION = 3;

/**
 * Generated files of an icon in static/icons/. Every icon has its own addresses: the iPhone and
 * the Mac keep icons for a long time and would otherwise show the one picked before.
 */
export function appIconPath(
	icon: AppIcon,
	file: 'manifest.webmanifest' | 'favicon.svg' | 'apple-touch-icon.png' | 'icon-192.png'
): string {
	return `/icons/${icon}/${file}?v=${ICON_VERSION}`;
}
