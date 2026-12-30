import { refreshAll } from '$app/navigation';
import { t } from '#lib/i18n/feedback/index.ts';
import { postAction } from './actions.ts';
import type { Flash } from './flash.ts';
import { toast } from './toast.svelte.ts';

/** Shows a flash hint as toast; a deleted booking gets "Rückgängig". */
export function showFlash(flash: Flash): void {
	const restoreId = flash.restoreId;
	if (!restoreId) {
		toast(flash.text);
		return;
	}
	toast(flash.text, {
		kind: 'info',
		action: {
			label: t.undo,
			run: async () => {
				const ok = await postAction('/buchungen?/restore', { id: restoreId });
				await refreshAll();
				toast(ok ? t.bookingRestored : t.bookingNotRestored, {
					kind: ok ? 'ok' : 'error'
				});
			}
		}
	});
}
