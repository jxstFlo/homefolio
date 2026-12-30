import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	// sent again on every page change: the numbers of the new page are written in this language
	void url.pathname;
	return {
		language: locals.language,
		theme: locals.theme,
		accent: locals.accent,
		appIcon: locals.appIcon,
		privacy: locals.privacy,
		openPrivate: locals.openPrivate,
		lockAfter: locals.lockAfter
	};
};
