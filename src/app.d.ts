import type { Theme } from '#lib/server/settings.ts';
import type { SheetState } from '#lib/ui/sheets.svelte.ts';

declare global {
	namespace App {
		interface Locals {
			/** The logged-in user, or null. */
			user: { id: string } | null;
			/** Id of the session of this device (for "sign out other devices"). */
			sessionId: string | null;
			/** Language of this request; numbers in it are read and written accordingly. */
			language: import('#lib/i18n/language.ts').Language;
			theme: Theme;
			/** Picked accent colour (#rrggbb) or null for the default blue. */
			accent: string | null;
			/** Picked app icon (src/lib/app-icon.ts). */
			appIcon: import('#lib/app-icon.ts').AppIcon;
			/** Privacy mode: amounts are hidden everywhere except in the bookings. */
			privacy: boolean;
			/** Setting "Im Privatmodus öffnen": every start is hidden, showing takes Face ID. */
			openPrivate: boolean;
			/** App lock setting (Face ID before financial data, see src/lib/server/auth/lock.ts). */
			lockAfter: import('#lib/app-lock.ts').LockAfter;
		}
		// interface Error {}
		// interface PageData {}
		interface PageState {
			/** A form route shown as bottom sheet (see src/lib/ui/sheets.svelte.ts). */
			sheet?: SheetState;
		}
		// interface Platform {}
	}
}

export {};
