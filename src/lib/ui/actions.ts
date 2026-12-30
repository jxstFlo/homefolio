import { deserialize } from '$app/forms';
import { tellLanguage } from './language.ts';

/**
 * Sends a form action without a page (e.g. "Rückgängig" in a toast, swipe to delete).
 * Returns true when the server accepted it (success or redirect).
 */
export async function postAction(
	action: string,
	fields: Record<string, string> = {}
): Promise<boolean> {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	tellLanguage();
	try {
		const response = await fetch(action, {
			method: 'POST',
			body,
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		return result.type === 'success' || result.type === 'redirect';
	} catch {
		return false;
	}
}
