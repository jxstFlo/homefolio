// Saving like a native app: inside a sheet the sheet closes right away (optimistic), the screen
// below refreshes and a toast confirms. If the server rejects the input, the sheet comes back
// with the messages. On a normal page, SvelteKit's default behaviour applies.

import type { ActionResult, SubmitFunction } from '$app/forms';
import { goto, refreshAll } from '$app/navigation';
import { navigating, page } from '$app/state';
import { t } from '#lib/i18n/feedback/index.ts';
import { readFlash } from './flash.ts';
import { showFlash } from './flash-toast.ts';
import { getSheetContext, openSheet } from './sheets.svelte.ts';
import { toast } from './toast.svelte.ts';

interface Options {
	/** Close the sheet before the server answered (default true). */
	optimistic?: boolean;
	/** Called before sending, e.g. to cancel and store offline instead. */
	before?: (input: Parameters<SubmitFunction>[0]) => boolean | void;
	/**
	 * The server did not answer (off, restarting, VPN off). Return true when the input is taken
	 * care of, e.g. stored on the device; otherwise the form comes back with a message.
	 */
	unreachable?: (formData: FormData) => boolean | Promise<boolean>;
	/** Reset the form fields after a successful save on a normal page. */
	reset?: boolean;
}

type ErrorResult = Extract<ActionResult, { type: 'error' }>;

/** The app itself never answered – an error inside the app comes with a status. */
export const isUnreachable = (result: ActionResult): boolean =>
	result.type === 'error' && result.status === undefined;

/**
 * Something went wrong that is not about the input. Only a message: SvelteKit's default would
 * replace the screen by the error page, and with it everything that was typed.
 */
export function toastError(result: ErrorResult): void {
	toast(isUnreachable(result) ? t.unreachable : t.failed, { kind: 'error' });
}

type Answer = Parameters<Exclude<Awaited<ReturnType<SubmitFunction>>, void>>[0];

/**
 * `update()` of a form that stays on its page. Whoever tapped another tab in the meantime gets
 * there and stays there; on its own `update()` cancels that or comes back to the form.
 */
export async function updateInPlace(
	{ action, result, update }: Pick<Answer, 'action' | 'result' | 'update'>,
	options: { reset?: boolean } = {}
): Promise<void> {
	await navigating.complete?.catch(() => {});
	if (result.type !== 'redirect' && action.pathname !== page.url.pathname) {
		// the messages belong to the form that is no longer there
		if (result.type === 'success') await refreshAll();
		return;
	}
	await update({ ...options, navigate: false });
}

/**
 * Submit handler for `use:enhance`. Call it while the component initialises
 * (it needs the sheet context): `const submit = formSubmit();` … `use:enhance={submit}`.
 */
export function formSubmit(options: Options = {}): SubmitFunction {
	const sheet = getSheetContext();
	return (input) => {
		if (options.before?.(input) === false) {
			input.cancel();
			return;
		}
		const leaves = /^\?\/(delete|remove)/.test(input.action.search);
		if (sheet && options.optimistic !== false) sheet.hide();

		return async (answer) => {
			const { result, formData } = answer;
			if (result.type === 'error') {
				if (isUnreachable(result) && (await options.unreachable?.(formData))) return;
				sheet?.show();
				// the handler above has already said why
				if (!(isUnreachable(result) && options.unreachable)) toastError(result);
				return;
			}
			if (!sheet) {
				if (result.type === 'redirect') {
					// the second entry in a row leads to the same address: load the new values anyway
					await goto(result.location, { refreshAll: true });
					return;
				}
				await updateInPlace(answer, { reset: options.reset ?? false });
				if (result.type === 'failure' && !result.data?.question) {
					const errors = (result.data?.errors ?? {}) as Record<string, string>;
					toast(errors._form ?? t.notSaved, { kind: 'error' });
				} else if (result.type === 'success') {
					toast(t.saved);
				}
				return;
			}

			if (result.type === 'redirect') {
				const target = new URL(result.location, location.href);
				const own = new URL(location.href);
				// e.g. a template without amount: reopen the same form, prefilled
				if (target.pathname === own.pathname && own.pathname !== sheet.baseUrl.pathname) {
					await sheet.close();
					await openSheet(target.pathname + target.search);
					return;
				}
				await sheet.close();
				const base = sheet.baseUrl;
				// Deleted what the screen below shows (e.g. the account) → go to the list.
				if (
					leaves &&
					target.pathname !== base.pathname &&
					own.pathname.startsWith(base.pathname + '/')
				) {
					await goto(target);
					return;
				}
				const flash = readFlash(target);
				await refreshAll();
				showFlash(flash ?? { text: t.saved });
				return;
			}
			if (result.type === 'success') {
				await sheet.close();
				await refreshAll();
				toast(t.saved);
				return;
			}
			sheet.show(result.data);
			// The form asks something back: it says so itself, a message would cover "Speichern".
			if (result.data?.question) return;
			const errors = (result.data?.errors ?? {}) as Record<string, string>;
			toast(errors._form ?? t.notSaved, { kind: 'error' });
		};
	};
}
