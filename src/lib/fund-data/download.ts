import { readBytes, ResponseTooLargeError } from '#lib/limited-response.ts';
import type { FetchFn } from '#lib/prices/types.ts';
import { t as errorTexts } from '#lib/i18n/fetchErrors/index.ts';
import { t } from '#lib/i18n/prices/index.ts';

const TIMEOUT = 30_000;

/** What went wrong, in words for the page ("Anbieterdaten nicht geladen: …"). */
function explain(label: string, error: unknown): Error {
	if (error instanceof ResponseTooLargeError)
		return new Error(errorTexts.fileTooLarge(label), { cause: error });
	const name = error instanceof Error ? error.name : '';
	return new Error(
		name === 'TimeoutError' || name === 'AbortError'
			? errorTexts.tooSlow(label)
			: errorTexts.unreachable(label),
		{ cause: error }
	);
}

function statusMessage(label: string, status: number): string {
	if (status === 404 || status === 410) return t.moved(label, status);
	if (status >= 500) return t.down(label, status);
	return t.refused(label, status);
}

/** Loads a file of a fund provider completely; every failure becomes a message for people. */
export async function download(label: string, url: string, fetchFn: FetchFn): Promise<Uint8Array> {
	let response: Response;
	let data: Uint8Array;
	try {
		response = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT) });
		data = await readBytes(response);
	} catch (error) {
		throw explain(label, error);
	}
	if (!response.ok) throw new Error(statusMessage(label, response.status));
	// moved addresses often answer with an ordinary page and status 200
	if (/^\s*<(!doctype html|html)/i.test(new TextDecoder().decode(data.subarray(0, 200))))
		throw new Error(errorTexts.webPage(label));
	return data;
}
