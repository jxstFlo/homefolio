// The server accepts bodies up to BODY_SIZE_LIMIT (512 MB), because a backup is restored through
// the browser. Everything else is small, so nobody can fill the memory – least of all before login.

export const MAX_BODY_BYTES = 1024 * 1024;

const isRestore = (url: URL) =>
	url.pathname === '/einstellungen' && url.searchParams.has('/restore');

/** HTTP status to refuse a request with because of its size, or null when it is fine. */
export function bodyLimitError(
	event: { request: Request; url: URL },
	loggedIn: boolean
): 411 | 413 | null {
	const { request, url } = event;
	const length = request.headers.get('content-length');
	if (length !== null) {
		if (Number(length) <= MAX_BODY_BYTES || (loggedIn && isRestore(url))) return null;
		return 413;
	}
	// Without a length the size is unknown. Browsers always send it for forms and JSON; the
	// shortcut API reads the body only after checking its key.
	const streamed = request.headers.has('transfer-encoding');
	if (streamed && !loggedIn && !url.pathname.startsWith('/api/kurzbefehl/')) return 411;
	return null;
}
