import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cents, parseQuantity, priceE4, type Quantity } from '../../../src/lib/money/index.ts';
import { createAccount } from '../../../src/lib/server/services/accounts.ts';
import {
	createSecurity,
	createTrade,
	deleteTrade,
	getSecurity,
	listPositions,
	listTrades,
	PortfolioError,
	setPrice,
	transferHolding,
	updateSecurity,
	updateTrade,
	type TradeInput
} from '../../../src/lib/server/services/portfolio.ts';
import { netWorthBreakdown } from '../../../src/lib/server/services/networth.ts';
import { netWorthSeries, rebuildSnapshots } from '../../../src/lib/server/services/snapshots.ts';
import { inLanguage } from '../../../src/lib/server/language.ts';
import { createTestDb, type TestDb } from '../../fixtures/db.ts';

let test: TestDb;
let ledger: string;
let exchange: string;
let btc: string;
let eth: string;

const q = (text: string): Quantity => parseQuantity(text)!;

function wallet(name: string): string {
	return createAccount(test.db, {
		name,
		bankId: null,
		type: 'crypto_wallet',
		openingBalanceCents: cents(0),
		openingDate: '2026-01-01',
		includeInNetWorth: true
	});
}

function trade(input: Partial<TradeInput> & Pick<TradeInput, 'type' | 'date'>): string {
	return createTrade(test.db, {
		accountId: exchange,
		securityId: btc,
		quantity: null,
		price: null,
		amountCents: null,
		feesCents: cents(0),
		taxesCents: cents(0),
		splitRatio: null,
		note: null,
		cashAccountId: null,
		...input
	});
}

const position = (account: string, security = btc) =>
	listPositions(test.db).find((p) => p.accountId === account && p.securityId === security);

beforeEach(() => {
	test = createTestDb();
	exchange = wallet('Börse');
	ledger = wallet('Ledger');
	btc = createSecurity(test.db, {
		name: 'Bitcoin',
		isin: null,
		symbol: 'BTC-EUR',
		kind: 'crypto',
		currency: 'EUR',
		priceFetch: true
	});
	eth = createSecurity(test.db, {
		name: 'Ethereum',
		isin: null,
		symbol: 'ETH-EUR',
		kind: 'crypto',
		currency: 'EUR',
		priceFetch: true,
		quantityDecimals: 18
	});
});
afterEach(() => test.cleanup());

describe('crypto securities', () => {
	it('allow 8 decimals by default, up to 18 when set', () => {
		expect(getSecurity(test.db, btc)?.quantityDecimals).toBe(8);
		expect(getSecurity(test.db, eth)?.quantityDecimals).toBe(18);
		const share = createSecurity(test.db, {
			name: 'Aktie',
			isin: null,
			symbol: null,
			kind: 'stock',
			currency: 'EUR',
			priceFetch: false
		});
		expect(getSecurity(test.db, share)?.quantityDecimals).toBe(6);
	});

	it('refuse more decimals than the coin allows', () => {
		expect(() =>
			trade({ type: 'buy', date: '2026-02-01', quantity: q('0,000000001'), amountCents: cents(1) })
		).toThrow(PortfolioError);
		try {
			trade({ type: 'buy', date: '2026-02-01', quantity: q('0,000000001'), amountCents: cents(1) });
		} catch (error) {
			expect((error as PortfolioError).errors.quantity).toBe(
				'Höchstens 8 Nachkommastellen für Bitcoin.'
			);
		}
		// no security chosen yet: the message still is in one language
		inLanguage('en', () => {
			const quantity = q('0.000000001');
			expect(() => trade({ type: 'buy', date: '2026-02-01', quantity, securityId: null })).toThrow(
				expect.objectContaining({
					errors: expect.objectContaining({
						quantity: 'At most 6 decimal places for this security.'
					})
				})
			);
		});
		// one satoshi is fine
		trade({ type: 'buy', date: '2026-02-01', quantity: q('0,00000001'), amountCents: cents(1) });
		// one wei of Ether, too (worth less than a cent)
		trade({
			type: 'buy',
			date: '2026-02-01',
			securityId: eth,
			quantity: q('0,000000000000000001'),
			amountCents: cents(0)
		});
		expect(position(exchange, eth)?.quantity).toBe(1n);
		// 1 cent for one wei would be a price of 10.000.000.000.000.000 € – explained, no crash
		expect(() =>
			trade({
				type: 'buy',
				date: '2026-02-01',
				securityId: eth,
				quantity: q('0,000000000000000001'),
				amountCents: cents(1)
			})
		).toThrow('passen nicht zusammen');
	});

	it('a savings plan buys as many satoshi as the amount pays for', () => {
		// 25,00 € at 87.654,3210 € = 0,000285212… BTC → 0,00028521
		trade({
			type: 'buy',
			date: '2026-02-01',
			price: priceE4(876_543_210),
			amountCents: cents(2_500)
		});
		expect(position(exchange)?.quantity).toBe(q('0,00028521'));
	});
});

describe('wallet trades with cost and gain', () => {
	beforeEach(() => {
		// 0,5 BTC for 20.000 € + 10 € fee, then 0,25 BTC for 12.000 €
		trade({
			type: 'buy',
			date: '2026-02-01',
			quantity: q('0,5'),
			amountCents: cents(2_000_000),
			feesCents: cents(1_000)
		});
		trade({ type: 'buy', date: '2026-03-01', quantity: q('0,25'), amountCents: cents(1_200_000) });
	});

	it('averages the cost and realizes the gain of a sale', () => {
		expect(position(exchange)).toMatchObject({ quantity: q('0,75'), costCents: 3_201_000 });
		// sell 0,3 BTC for 15.000 €: cost 0,3/0,75 × 32.010 € = 12.804 € → gain 2.196 €
		trade({ type: 'sell', date: '2026-04-01', quantity: q('0,3'), amountCents: cents(1_500_000) });
		expect(position(exchange)).toMatchObject({
			quantity: q('0,45'),
			costCents: 1_920_600,
			realizedCents: 219_600
		});
	});

	it('a network fee in BTC removes the coins and counts their cost as fee', () => {
		// 0,0001 BTC fee: cost 0,0001/0,75 × 32.010 € = 4,268 € → 4,27 €
		trade({ type: 'fee', date: '2026-04-01', quantity: q('0,0001') });
		expect(position(exchange)).toMatchObject({
			quantity: q('0,7499'),
			costCents: 3_200_573,
			feesCents: 1_000 + 427,
			realizedCents: 0
		});
	});

	it('a fee in BTC needs the coin and cannot exceed the holding', () => {
		expect(() =>
			trade({ type: 'fee', date: '2026-04-01', securityId: null, quantity: q('0,0001') })
		).toThrow(PortfolioError);
		expect(() => trade({ type: 'fee', date: '2026-04-01', quantity: q('1') })).toThrow(
			PortfolioError
		);
	});
});

describe('transfer between wallets', () => {
	beforeEach(() => {
		trade({
			type: 'buy',
			date: '2026-02-01',
			quantity: q('0,5'),
			amountCents: cents(2_000_000),
			feesCents: cents(1_000)
		});
		trade({ type: 'buy', date: '2026-03-01', quantity: q('0,25'), amountCents: cents(1_200_000) });
		setPrice(test.db, btc, '2026-04-01', priceE4(600_000_000), 'manual');
	});

	const move = (quantity: string, date = '2026-04-01') =>
		transferHolding(test.db, {
			fromAccountId: exchange,
			toAccountId: ledger,
			securityId: btc,
			date,
			quantity: q(quantity),
			note: null
		});

	it('moves the coins with their cost, without gain or loss', () => {
		move('0,3');
		// cost 0,3/0,75 × 32.010 € = 12.804 €
		expect(position(exchange)).toMatchObject({
			quantity: q('0,45'),
			costCents: 1_920_600,
			realizedCents: 0
		});
		expect(position(ledger)).toMatchObject({
			quantity: q('0,3'),
			costCents: 1_280_400,
			realizedCents: 0
		});
		// together still 0,75 BTC at a cost of 32.010 €
		expect(position(exchange)!.costCents + position(ledger)!.costCents).toBe(3_201_000);
	});

	it('moving everything takes the whole cost along', () => {
		move('0,75');
		expect(position(exchange)?.quantity ?? 0n).toBe(0n);
		expect(position(ledger)).toMatchObject({ quantity: q('0,75'), costCents: 3_201_000 });
	});

	it('refuses more than the wallet held on that day', () => {
		expect(() => move('0,6', '2026-02-15')).toThrow(/0,5 Stück/);
		expect(() =>
			transferHolding(test.db, {
				fromAccountId: exchange,
				toAccountId: exchange,
				securityId: btc,
				date: '2026-04-01',
				quantity: q('0,1'),
				note: null
			})
		).toThrow(PortfolioError);
	});

	it('both legs belong together: one cannot be edited, deleting one deletes both', () => {
		move('0,3');
		const legs = listTrades(test.db).filter((t) => t.type.startsWith('transfer_'));
		expect(legs).toHaveLength(2);
		const out = legs.find((t) => t.type === 'transfer_out')!;
		expect(() =>
			updateTrade(test.db, out.id, {
				accountId: exchange,
				securityId: btc,
				date: '2026-04-01',
				type: 'transfer_out',
				quantity: q('0,1'),
				price: null,
				amountCents: null,
				feesCents: cents(0),
				taxesCents: cents(0),
				splitRatio: null,
				note: null,
				cashAccountId: null
			})
		).toThrow(PortfolioError);
		deleteTrade(test.db, out.id);
		expect(listTrades(test.db).filter((t) => t.type.startsWith('transfer_'))).toHaveLength(0);
		expect(position(exchange)?.quantity).toBe(q('0,75'));
	});
});

describe('changing the decimals of a coin', () => {
	it('fewer decimals only while no transaction uses more', () => {
		trade({ type: 'buy', date: '2026-02-01', quantity: q('0,00000001'), amountCents: cents(1) });
		const input = {
			name: 'Bitcoin',
			isin: null,
			symbol: 'BTC-EUR',
			kind: 'crypto' as const,
			currency: 'EUR',
			priceFetch: true
		};
		expect(() => updateSecurity(test.db, btc, { ...input, quantityDecimals: 6 })).toThrow(
			'mehr Nachkommastellen'
		);
		updateSecurity(test.db, btc, { ...input, quantityDecimals: 18 });
		expect(getSecurity(test.db, btc)?.quantityDecimals).toBe(18);
		// without a value the setting stays
		updateSecurity(test.db, btc, input);
		expect(getSecurity(test.db, btc)?.quantityDecimals).toBe(18);
	});
});

describe('crypto as its own asset class', () => {
	it('counts wallets and coins in a depot as crypto, in the net worth and its history', () => {
		const depot = createAccount(test.db, {
			name: 'Depot',
			bankId: null,
			type: 'brokerage',
			openingBalanceCents: cents(0),
			openingDate: '2026-01-01',
			includeInNetWorth: true
		});
		const etf = createSecurity(test.db, {
			name: 'Welt-ETF',
			isin: null,
			symbol: null,
			kind: 'etf',
			currency: 'EUR',
			priceFetch: false
		});
		// wallet: 0,5 BTC; depot: 0,1 BTC and 10 ETF shares
		trade({ type: 'buy', date: '2026-02-01', quantity: q('0,5'), amountCents: cents(2_000_000) });
		trade({
			type: 'buy',
			date: '2026-02-01',
			accountId: depot,
			quantity: q('0,1'),
			amountCents: cents(400_000)
		});
		trade({
			type: 'buy',
			date: '2026-02-01',
			accountId: depot,
			securityId: etf,
			quantity: q('10'),
			amountCents: cents(100_000)
		});
		setPrice(test.db, btc, '2026-02-02', priceE4(500_000_000), 'manual'); // 50.000 €
		setPrice(test.db, etf, '2026-02-02', priceE4(1_100_000), 'manual'); // 110 €
		// crypto: 0,6 × 50.000 € = 30.000 €; depot: 10 × 110 € = 1.100 €
		expect(netWorthBreakdown(test.db, '2026-02-03')).toMatchObject({
			depotCents: 110_000,
			cryptoCents: 3_000_000,
			netWorthCents: 3_110_000
		});
		rebuildSnapshots(test.db, '2026-02-03');
		const series = netWorthSeries(test.db);
		expect(series.at(-1)).toMatchObject({ date: '2026-02-03', valueCents: 3_110_000 });
		expect(netWorthSeries(test.db, [exchange]).at(-1)?.valueCents).toBe(2_500_000);
	});
});
