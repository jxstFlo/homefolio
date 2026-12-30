// Drag to reorder ("Bearbeiten" in Konten), like the reorder handles in iOS lists.
// Pointer events cover finger and mouse; only transforms move while dragging (smooth in Safari),
// the real order changes once at the end through `onmove`. The handle also works with the
// arrow keys (accessibility, and a fallback without a pointer).

import { tick } from 'svelte';

interface Options {
	/** Items that can be moved, in their current order. */
	items: () => HTMLElement[];
	/** Called once when an item is dropped at a new place. */
	onmove: (from: number, to: number) => void;
}

const MOVE_EASE = 'transform 200ms cubic-bezier(0.32, 0.72, 0, 1)';

/** New place of the dragged item: how many of the others lie above its centre. */
export function dropIndex(centers: number[], from: number, draggedCenter: number): number {
	let index = 0;
	centers.forEach((center, i) => {
		if (i !== from && center < draggedCenter) index++;
	});
	return index;
}

/** Use on the handle: `{@attach sortHandle(index, options)}`. */
export function sortHandle(index: number, options: Options) {
	return (handle: HTMLElement) => {
		let pointer: number | null = null;
		let startY = 0;
		let target = index;
		let items: HTMLElement[] = [];
		let centers: number[] = [];
		let height = 0;

		const reset = () => {
			for (const item of items) {
				item.style.transition = '';
				item.style.transform = '';
				item.style.zIndex = '';
				item.style.boxShadow = '';
				item.style.position = '';
				delete item.dataset.dragging;
			}
		};

		const onDown = (event: PointerEvent) => {
			if (pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
			event.preventDefault();
			pointer = event.pointerId;
			handle.setPointerCapture?.(event.pointerId);
			items = options.items();
			const boxes = items.map((item) => item.getBoundingClientRect());
			centers = boxes.map((box) => box.top + box.height / 2);
			height = boxes[index]?.height ?? 0;
			startY = event.clientY;
			target = index;
			const dragged = items[index];
			if (!dragged) return;
			dragged.dataset.dragging = '1';
			dragged.style.position = 'relative';
			dragged.style.zIndex = '20';
			dragged.style.transition = 'box-shadow 150ms ease';
			dragged.style.boxShadow = 'var(--shadow-float, 0 8px 24px rgb(0 0 0 / 0.18))';
			for (const [i, item] of items.entries()) if (i !== index) item.style.transition = MOVE_EASE;
		};

		const onMove = (event: PointerEvent) => {
			if (event.pointerId !== pointer) return;
			const dy = event.clientY - startY;
			items[index].style.transform = `translate3d(0, ${dy}px, 0) scale(1.02)`;
			target = dropIndex(centers, index, centers[index] + dy);
			for (const [i, item] of items.entries()) {
				if (i === index) continue;
				let shift = 0;
				if (index < i && i <= target) shift = -height;
				else if (target <= i && i < index) shift = height;
				item.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : '';
			}
		};

		const onUp = (event: PointerEvent) => {
			if (event.pointerId !== pointer) return;
			pointer = null;
			reset();
			if (target !== index) options.onmove(index, target);
		};

		const onKey = (event: KeyboardEvent) => {
			const count = options.items().length;
			const to =
				event.key === 'ArrowUp' && index > 0
					? index - 1
					: event.key === 'ArrowDown' && index < count - 1
						? index + 1
						: null;
			if (to === null) return;
			event.preventDefault();
			options.onmove(index, to);
			// the row moves in the DOM, which takes the focus away: give it back right after the
			// update (and once more in the next frame, in case the update came later)
			void tick().then(() => handle.focus());
			requestAnimationFrame(() => handle.focus());
		};

		// inside a sheet: moving a row must not pull the sheet down
		const keepTouch = (event: TouchEvent) => event.stopPropagation();

		handle.addEventListener('touchstart', keepTouch, { passive: true });
		handle.addEventListener('pointerdown', onDown);
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
		handle.addEventListener('pointercancel', onUp);
		handle.addEventListener('keydown', onKey);
		return () => {
			handle.removeEventListener('touchstart', keepTouch);
			handle.removeEventListener('pointerdown', onDown);
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			handle.removeEventListener('pointercancel', onUp);
			handle.removeEventListener('keydown', onKey);
		};
	};
}
