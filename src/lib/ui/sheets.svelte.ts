// Forms open as bottom sheets on top of the current screen (shallow routing): the address
// changes to the form's own address, the form's data is loaded with `preloadData`, and the
// form's page component is shown inside a <Sheet>. "Back" (button, swipe down, browser) closes
// it again. Opening the same address directly shows the form as a normal page.

import type { Component } from 'svelte';
import { getContext, setContext } from 'svelte';
import { goto, preloadData } from '$app/navigation';
import type { Language } from '#lib/i18n/language.ts';
import { followLanguage } from './language.ts';

type PageModule = { default: Component<{ data: Record<string, unknown>; form?: unknown }> };

/** Routes whose page is a form and opens as a sheet (route id → page component). */
const SHEET_ROUTES: Record<string, () => Promise<PageModule>> = {
	'/(app)/buchungen/neu': () => import('../../routes/(app)/buchungen/neu/+page.svelte') as never,
	'/(app)/buchungen/[id]': () => import('../../routes/(app)/buchungen/[id]/+page.svelte') as never,
	'/(app)/konten/neu': () => import('../../routes/(app)/konten/neu/+page.svelte') as never,
	'/(app)/konten/[id]/bearbeiten': () =>
		import('../../routes/(app)/konten/[id]/bearbeiten/+page.svelte') as never,
	'/(app)/konten/[id]/abgleichen': () =>
		import('../../routes/(app)/konten/[id]/abgleichen/+page.svelte') as never,
	'/(app)/konten/[id]/zinsen/[rate]': () =>
		import('../../routes/(app)/konten/[id]/zinsen/[rate]/+page.svelte') as never,
	'/(app)/konten/banken/[id]': () =>
		import('../../routes/(app)/konten/banken/[id]/+page.svelte') as never,
	'/(app)/uebersicht': () => import('../../routes/(app)/uebersicht/+page.svelte') as never,
	'/(app)/budgets/neu': () => import('../../routes/(app)/budgets/neu/+page.svelte') as never,
	'/(app)/budgets/[id]': () => import('../../routes/(app)/budgets/[id]/+page.svelte') as never,
	'/(app)/dauerauftraege/[id]': () =>
		import('../../routes/(app)/dauerauftraege/[id]/+page.svelte') as never,
	'/(app)/dauerauftraege/[id]/betraege/[change]': () =>
		import('../../routes/(app)/dauerauftraege/[id]/betraege/[change]/+page.svelte') as never,
	'/(app)/kategorien/[id]': () =>
		import('../../routes/(app)/kategorien/[id]/+page.svelte') as never,
	'/(app)/vorlagen/[id]': () => import('../../routes/(app)/vorlagen/[id]/+page.svelte') as never,
	'/(app)/depot/transaktionen/[id]': () =>
		import('../../routes/(app)/depot/transaktionen/[id]/+page.svelte') as never,
	'/(app)/depot/rebalancing/ziele': () =>
		import('../../routes/(app)/depot/rebalancing/ziele/+page.svelte') as never,
	'/(app)/depot/sparplaene/[id]': () =>
		import('../../routes/(app)/depot/sparplaene/[id]/+page.svelte') as never,
	'/(app)/depot/sparplaene/[id]/betraege/[change]': () =>
		import('../../routes/(app)/depot/sparplaene/[id]/betraege/[change]/+page.svelte') as never,
	'/(app)/depot/wertpapiere/neu': () =>
		import('../../routes/(app)/depot/wertpapiere/neu/+page.svelte') as never,
	'/(app)/steuern/angaben': () =>
		import('../../routes/(app)/steuern/angaben/+page.svelte') as never,
	'/(app)/steuern/freistellung/[bank]/[year]': () =>
		import('../../routes/(app)/steuern/freistellung/[bank]/[year]/+page.svelte') as never,
	'/(app)/vermoegen/ziele/[id]': () =>
		import('../../routes/(app)/vermoegen/ziele/[id]/+page.svelte') as never
};

export function sheetLoader(routeId: string | null | undefined) {
	return routeId ? SHEET_ROUTES[routeId] : undefined;
}

export interface SheetState {
	href: string;
	data: Record<string, unknown>;
	/** Result of a failed save, so the reopened sheet shows the messages. */
	form?: unknown;
}

/**
 * Opens `href` as a sheet if it is a form route; otherwise navigates there normally.
 * Large screens and missing JavaScript simply get the normal page.
 */
export async function openSheet(href: string): Promise<void> {
	// a plain value, not reactive state
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const url = new URL(href, location.href);
	const result = await preloadData(url.href);
	if (result.type !== 'loaded' || result.status !== 200) {
		await goto(url);
		return;
	}
	// the form comes from the server, the page around it may still speak another language
	followLanguage(result.data.language as Language);
	await goto(url, {
		shallow: true,
		state: { sheet: { href: url.pathname + url.search, data: result.data } }
	});
}

/** Click handler for links that should open as a sheet: `<a href onclick={sheetLink}>`. */
export function sheetLink(event: MouseEvent): void {
	if (event.defaultPrevented || event.button !== 0) return;
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	const anchor = event.currentTarget as HTMLAnchorElement;
	event.preventDefault();
	void openSheet(anchor.href);
}

/** Goes one step back in the history and waits until the app has followed. */
export function historyBack(): Promise<void> {
	return new Promise((resolve) => {
		const done = () => setTimeout(resolve, 0);
		window.addEventListener('popstate', done, { once: true });
		history.back();
	});
}

/** Lets page components know that they are shown inside a sheet. */
export interface SheetContext {
	/** Hides the sheet right away (optimistic save) without leaving it. */
	hide: () => void;
	/** Shows a hidden sheet again, e.g. with error messages. */
	show: (form?: unknown) => void;
	/** Closes the sheet (history back). */
	close: () => Promise<void>;
	/** Address of the screen below the sheet. */
	readonly baseUrl: URL;
}

const KEY = Symbol('sheet');

export function setSheetContext(context: SheetContext): void {
	setContext(KEY, context);
}

export function getSheetContext(): SheetContext | undefined {
	return getContext<SheetContext | undefined>(KEY);
}
