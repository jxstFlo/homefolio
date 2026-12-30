// Browser side of passkeys (Face ID / Touch ID).
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { tellLanguage } from './language.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';
import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';

export function passkeysSupported(): boolean {
	return typeof window !== 'undefined' && 'PublicKeyCredential' in window;
}

/** This page is still open from before, but the device is no longer signed in (password reset). */
export class SignedOutError extends Error {}

async function post(url: string, body?: unknown): Promise<Record<string, unknown>> {
	tellLanguage(); // the answer may be a message to show
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
	// Without a session the server answers with the sign-in page, without a password with the set-up.
	if (response.redirected || response.status === 401) {
		throw new SignedOutError(String(data.error ?? feedbackTexts.notSignedIn));
	}
	if (!response.ok) throw new Error(String(data.error ?? commonTexts.notWorked));
	return data;
}

/** The device asks for Face ID and creates a passkey for this app. */
export async function registerPasskey(): Promise<void> {
	const optionsJSON = await post('/api/passkeys/optionen');
	const response = await startRegistration({ optionsJSON: optionsJSON as never });
	await post('/api/passkeys', response);
}

/** Signs in with a passkey; returns where to go next. */
export async function signInWithPasskey(redirectTo: string | null): Promise<string> {
	const optionsJSON = await post('/login/passkey/optionen');
	const response = await startAuthentication({ optionsJSON: optionsJSON as never });
	const result = await post('/login/passkey', { response, redirectTo });
	return String(result.redirect ?? '/');
}

/** Unlocks the app (lock screen) with Face ID; returns where to go next. */
export async function unlockWithPasskey(redirectTo: string | null): Promise<string> {
	const optionsJSON = await post('/sperre/passkey/optionen');
	const response = await startAuthentication({ optionsJSON: optionsJSON as never });
	const result = await post('/sperre/passkey', { response, redirectTo });
	return String(result.redirect ?? '/');
}

/** Turns the browser's error into a sentence (cancelling is not an error). */
export function passkeyMessage(error: unknown): string | null {
	if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
		return null;
	}
	return error instanceof Error ? error.message : commonTexts.notWorked;
}
