import type { de } from './de.ts';

export const en: typeof de = {
	// When the app locks
	atOnce: 'Immediately',
	afterOneMinute: 'After 1 minute',
	afterFiveMinutes: 'After 5 minutes',
	off: 'Off',

	// Showing the amounts again (RevealSheet.svelte)
	showAmounts: 'Show amounts',
	fasterWithFaceId: 'It is quicker with Face ID: Settings → Set up Face ID.',
	showWithFaceId: 'Show with Face ID',
	showNeedsConnection: 'Showing the amounts only works with a connection.',

	// Lock screen
	unlockHint: 'Unlock the app to see your finances.',
	offlineHint:
		'No connection. Unlocking only works online, but you can still enter transactions. They are sent as soon as you are online again and have unlocked the app.',
	unlock: 'Unlock',
	unlockWithFaceId: 'Unlock with Face ID',
	unlockWithPassword: 'Unlock with password',
	entryHint:
		'The app is locked. New transactions are sent as soon as you are online and have unlocked the app.',
	backToLockScreen: 'Back to the lock screen'
};
