// Sheets and menus that lie on top of the page. The swipe from the left edge closes the topmost
// one before it leaves the page (src/lib/ui/edge-swipe.ts).

export interface Overlay {
	/** The part that follows the finger. */
	element: HTMLElement;
	close: () => void;
}

const open: Overlay[] = [];

/** Registers an open sheet; call the result when it is gone. */
export function addOverlay(overlay: Overlay): () => void {
	open.push(overlay);
	return () => {
		const index = open.indexOf(overlay);
		if (index >= 0) open.splice(index, 1);
	};
}

export function topOverlay(): Overlay | null {
	return open.at(-1) ?? null;
}
