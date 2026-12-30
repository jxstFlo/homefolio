// Invented market data in the shape of the public sources the app reads.

/** Yahoo chart response: three trading days of an invented ETF listed in Frankfurt (UTC+1). */
export const YAHOO_CHART = {
	chart: {
		result: [
			{
				meta: { currency: 'EUR', symbol: 'TEST.DE', gmtoffset: 3600 },
				// 2026-11-11, 12 and 13 at 08:00 UTC
				timestamp: [1794384000, 1794470400, 1794556800],
				indicators: { quote: [{ close: [101.5, null, 103.123456] }] }
			}
		],
		error: null
	}
};

export const YAHOO_SEARCH = {
	quotes: [
		{ symbol: 'TEST.DE', longname: 'Test World ETF', exchDisp: 'XETRA' },
		{ symbol: 'TEST.L', shortname: 'Test World', exchDisp: 'London' }
	]
};

export const ECB_XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
	<gesmes:subject>Reference rates</gesmes:subject>
	<Cube>
		<Cube time='2026-11-13'>
			<Cube currency='USD' rate='1.0812'/>
			<Cube currency='JPY' rate='162.35'/>
			<Cube currency='CHF' rate='0.9345'/>
		</Cube>
	</Cube>
</gesmes:Envelope>`;

/** Made-up 90-day history file of the ECB (three days). */
export const ECB_HISTORY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
	<Cube>
		<Cube time="2026-11-13">
			<Cube currency="USD" rate="1.0812"/>
			<Cube currency="CHF" rate="0.9345"/>
		</Cube>
		<Cube time="2026-11-12">
			<Cube currency="USD" rate="1.08"/>
			<Cube currency="CHF" rate="0.935"/>
		</Cube>
		<Cube time="2026-11-11">
			<Cube currency="USD" rate="1.0795"/>
			<Cube currency="CHF" rate="0.9361"/>
		</Cube>
	</Cube>
</gesmes:Envelope>`;

export function jsonFetch(routes: Record<string, unknown>): typeof fetch {
	return (async (input: RequestInfo | URL) => {
		const url = String(input);
		const key = Object.keys(routes).find((part) => url.includes(part));
		if (!key) return new Response('not found', { status: 404 });
		const body = routes[key];
		return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
	}) as typeof fetch;
}
