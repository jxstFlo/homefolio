// Short messages at the bottom of the screen ("Gespeichert", "Gelöscht – Rückgängig").

export interface Toast {
	id: number;
	text: string;
	kind: 'ok' | 'error' | 'info';
	action?: { label: string; run: () => void | Promise<void> };
}

export const toasts = $state<Toast[]>([]);

let next = 1;

export function toast(
	text: string,
	options: { kind?: Toast['kind']; action?: Toast['action']; duration?: number } = {}
): number {
	const id = next++;
	// Only one message at a time, like iOS – the newest wins.
	toasts.splice(0, toasts.length, { id, text, kind: options.kind ?? 'ok', action: options.action });
	const duration =
		options.duration ?? (options.action ? 6000 : options.kind === 'error' ? 6000 : 2600);
	setTimeout(() => dismissToast(id), duration);
	return id;
}

export function dismissToast(id: number): void {
	const index = toasts.findIndex((entry) => entry.id === id);
	if (index !== -1) toasts.splice(index, 1);
}
