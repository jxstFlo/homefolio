import { plural } from '../texts.ts';
import type { de } from './de.ts';

export const en: typeof de = {
	tooManyAttempts: (minutes) =>
		`Too many failed attempts. Please wait ${plural(minutes, 'minute', 'minutes')} and then try again.`,
	passwordTooShort: (min) => `The password needs at least ${min} characters.`,
	passwordTooLong: (max) => `The password is too long (${max} characters at most).`,
	passwordsDiffer: 'The two passwords do not match.',
	passwordNeeded: 'Please enter your password.',
	passwordWrong: 'The password is not correct.',
	password: 'Password',
	signOut: 'Sign out',
	setUp: 'Setup',
	firstAccountPage: 'First account',

	// Sign in with Face ID (passkeys)
	requestExpired: 'The request has expired. Please try again.',
	passkeyNotChecked: 'The passkey could not be verified.',
	passkeyUnknown: 'This passkey is not set up (any more).',
	tooManyAttemptsShort: 'Too many failed attempts. Please wait a moment.',
	passkeyNotYours: 'This passkey does not belong to you.',
	signIn: 'Sign in',
	restored: 'The backup was restored. Sign in with the password that belongs to this backup.',
	staysSignedIn: 'You stay signed in on this device for 90 days.',
	signInWithFaceId: 'Sign in with Face ID',
	signingIn: 'Signing in …',

	// First start
	welcome: 'Welcome!',
	welcomeHint: 'First choose a password. You will use it to sign in on all your devices.',
	atLeast: (min: string | number) => `At least ${min} characters.`,
	repeatPassword: 'Repeat password',
	settingUp: 'Setting up …',
	setPassword: 'Set password',
	stepTwo: 'Step 2 of 2',
	firstAccount: 'Your first account',
	firstAccountHint:
		'Enter the bank and the account you use most. You can add more accounts at any time.',
	currentBalance: 'Current balance',
	currentBalanceHint: 'As shown in your banking app right now.',
	later: 'Set up later',
	bankExample: 'e.g. Sparkasse'
};
