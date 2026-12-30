import { applyAction, deserialize, type ActionResult } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { navigating, page } from '$app/state';
import { toastError } from './forms.ts';
import { toast } from './toast.svelte.ts';
import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
import { t } from '#lib/i18n/appearance/index.ts';

/**
 * The accent colour somebody just picked: shown at once, saved a moment later. Until the server
 * has it, it wins over the colour in the data of the page (src/routes/+layout.svelte). It lives
 * here and not in the settings page, so leaving that page loses nothing.
 */
const pick = $state<{ color: string | null | undefined }>({ color: undefined });
let timer: ReturnType<typeof setTimeout> | undefined;
let saving = false;

/** The colour to show, given the saved one. */
export const shownAccent = (saved: string | null): string | null =>
	pick.color === undefined ? saved : pick.color;

/** `delay`: the iPhone reports every step in its colour picker, only the last one is saved. */
export function pickAccent(color: string | null, delay = 0): void {
	pick.color = color;
	clearTimeout(timer);
	timer = setTimeout(save, delay);
}

async function send(color: string | null): Promise<ActionResult> {
	try {
		const response = await fetch('/einstellungen?/accent', {
			method: 'POST',
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
			body: new URLSearchParams({ accent: color ?? '' })
		});
		return deserialize(await response.text());
	} catch {
		return { type: 'error', error: { message: 'unreachable', status: 0 } } as ActionResult;
	}
}

/** One request at a time, so the last pick is also the last one the server gets. */
async function save(): Promise<void> {
	if (saving) return;
	saving = true;
	try {
		while (pick.color !== undefined) {
			const color = pick.color;
			const result = await send(color);
			if (pick.color !== color) continue;
			if (result.type === 'success') {
				await navigating.complete?.catch(() => {});
				await refreshAll();
				if (pick.color !== color) continue;
				toast(feedbackTexts.saved);
				// a tab tapped during the reload stops it: then the pick stays until the next one
				if (page.data.accent !== color) return;
			} else if (result.type === 'error') toastError(result);
			else if (result.type === 'redirect') await applyAction(result);
			else toast(t.notSaved, { kind: 'error' });
			// from now on the saved colour counts again
			pick.color = undefined;
		}
	} finally {
		saving = false;
	}
}
