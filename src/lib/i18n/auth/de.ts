import { plural } from '../texts.ts';

export const de = {
	tooManyAttempts: (minutes: number) =>
		`Zu viele Fehlversuche. Bitte warte ${plural(minutes, 'Minute', 'Minuten')} und versuch es dann noch einmal.`,
	passwordTooShort: (min: number) => `Das Passwort braucht mindestens ${min} Zeichen.`,
	passwordTooLong: (max: number) => `Das Passwort ist zu lang (höchstens ${max} Zeichen).`,
	passwordsDiffer: 'Die beiden Passwörter stimmen nicht überein.',
	passwordNeeded: 'Bitte gib dein Passwort ein.',
	passwordWrong: 'Das Passwort stimmt nicht.',
	password: 'Passwort',
	signOut: 'Abmelden',
	setUp: 'Einrichtung',
	firstAccountPage: 'Erstes Konto',

	// Sign in with Face ID (passkeys)
	requestExpired: 'Die Anfrage ist abgelaufen. Bitte noch einmal versuchen.',
	passkeyNotChecked: 'Der Passkey konnte nicht geprüft werden.',
	passkeyUnknown: 'Dieser Passkey ist nicht (mehr) eingerichtet.',
	tooManyAttemptsShort: 'Zu viele Fehlversuche. Bitte warte kurz.',
	passkeyNotYours: 'Dieser Passkey gehört nicht zu dir.',
	signIn: 'Anmelden',
	restored:
		'Die Sicherung wurde eingespielt. Melde dich mit dem Passwort an, das zu dieser Sicherung gehört.',
	staysSignedIn: 'Du bleibst auf diesem Gerät 90 Tage angemeldet.',
	signInWithFaceId: 'Mit Face ID anmelden',
	signingIn: 'Anmelden …',

	// First start
	welcome: 'Willkommen!',
	welcomeHint:
		'Leg zuerst ein Passwort fest. Damit meldest du dich künftig auf all deinen Geräten an.',
	atLeast: (min: string | number) => `Mindestens ${min} Zeichen.`,
	repeatPassword: 'Passwort wiederholen',
	settingUp: 'Wird eingerichtet …',
	setPassword: 'Passwort festlegen',
	stepTwo: 'Schritt 2 von 2',
	firstAccount: 'Dein erstes Konto',
	firstAccountHint:
		'Trag die Bank und das Konto ein, das du am häufigsten nutzt. Weitere Konten kannst du später jederzeit anlegen.',
	currentBalance: 'Aktueller Kontostand',
	currentBalanceHint: 'So, wie er gerade in deiner Bank-App steht.',
	later: 'Später einrichten',
	bankExample: 'z. B. Sparkasse'
};
