import { describe, expect, it } from 'vitest';
import {
	applyTrade,
	averagePrice,
	cashEffect,
	completeTradeAmounts,
	EMPTY_POSITION,
	parseSplitRatio,
	positionFrom,
	PositionError,
	priceInEur,
	tradeConflict,
	valuation,
	type PositionTrade
} from '../../../src/lib/domain/portfolio.ts';
import { cents, fromMicro, priceE4 } from '../../../src/lib/money/index.ts';

const trade = (
	type: PositionTrade['type'],
	shares: number | null,
	amount: number,
	fees = 0,
	taxes = 0,
	splitRatio: string | null = null
): PositionTrade => ({
	type,
	quantity: shares === null ? null : fromMicro(Math.round(shares * 1_000_000)),
	amountCents: cents(amount),
	feesCents: cents(fees),
	taxesCents: cents(taxes),
	splitRatio
});

describe('positions (average cost)', () => {
	it('buying adds shares; fees are part of the cost', () => {
		// 10 × 100,00 € + 1,00 € fee → cost 1.001,00 € → 100,10 € per share
		const position = positionFrom([trade('buy', 10, 100_000, 100)]);
		expect(position.quantity).toBe(fromMicro(10_000_000));
		expect(position.costCents).toBe(100_100);
		expect(averagePrice(position)).toBe(priceE4(1_001_000));
		expect(position.feesCents).toBe(100);
	});

	it('averages several purchases', () => {
		// 10 × 100 € = 1.000 € and 10 × 120 € = 1.200 € → 20 shares, cost 2.200 €, avg 110 €
		const position = positionFrom([trade('buy', 10, 100_000), trade('buy', 10, 120_000)]);
		expect(position.costCents).toBe(220_000);
		expect(averagePrice(position)).toBe(priceE4(1_100_000));
	});

	it('selling realizes the difference to the average cost', () => {
		// avg 110 € · sell 5 × 130 € = 650 € with 1 € fee → cost part 550 € → gain 99 €
		const position = positionFrom([
			trade('buy', 10, 100_000),
			trade('buy', 10, 120_000),
			trade('sell', 5, 65_000, 100, 2_500)
		]);
		expect(position.quantity).toBe(fromMicro(15_000_000));
		expect(position.costCents).toBe(165_000);
		expect(position.realizedCents).toBe(9_900);
		expect(position.taxesCents).toBe(2_500);
		// the average price of the remaining shares does not change
		expect(averagePrice(position)).toBe(priceE4(1_100_000));
	});

	it('selling everything leaves no cost behind, even with odd numbers', () => {
		// 3 shares for 100,00 € → sell 1 (cost part 33,33 €), then 2 (rest 66,67 €)
		const position = positionFrom([
			trade('buy', 3, 10_000),
			trade('sell', 1, 4_000),
			trade('sell', 2, 8_000)
		]);
		expect(position.quantity).toBe(fromMicro(0));
		expect(position.costCents).toBe(0);
		// 40,00 − 33,33 + 80,00 − 66,67 = 20,00 €
		expect(position.realizedCents).toBe(2_000);
		expect(averagePrice(position)).toBeNull();
	});

	it('realizes a loss', () => {
		// buy 10 × 50 € = 500 € · sell 10 × 40 € = 400 € with 5 € fee → −105 €
		expect(
			positionFrom([trade('buy', 10, 50_000), trade('sell', 10, 40_000, 500)]).realizedCents
		).toBe(-10_500);
	});

	it('refuses to sell more than is held', () => {
		expect(() => positionFrom([trade('buy', 1, 10_000), trade('sell', 2, 20_000)])).toThrow(
			PositionError
		);
		expect(() => applyTrade(EMPTY_POSITION, trade('sell', 1, 100))).toThrow(PositionError);
	});

	it('counts dividends, fees and taxes without touching the cost', () => {
		const position = positionFrom([
			trade('buy', 10, 100_000),
			trade('dividend', null, 2_500, 0, 660),
			trade('fee', null, 390),
			trade('tax', null, 120)
		]);
		expect(position.costCents).toBe(100_000);
		expect(position.dividendsCents).toBe(2_500);
		expect(position.feesCents).toBe(390);
		expect(position.taxesCents).toBe(780);
	});

	it('a 4:1 split quadruples the shares and keeps the cost', () => {
		// 10 shares for 1.000 € → 40 shares → 25 € per share
		const position = positionFrom([
			trade('buy', 10, 100_000),
			trade('split', null, 0, 0, 0, '4:1')
		]);
		expect(position.quantity).toBe(fromMicro(40_000_000));
		expect(position.costCents).toBe(100_000);
		expect(averagePrice(position)).toBe(priceE4(250_000));
	});

	it('a 1:10 reverse split works with fractions', () => {
		const position = positionFrom([
			trade('buy', 15, 30_000),
			trade('split', null, 0, 0, 0, '1:10')
		]);
		expect(position.quantity).toBe(fromMicro(1_500_000));
	});

	it('transfers move shares with their cost basis without realizing a gain', () => {
		const position = positionFrom([trade('transfer_in', 10, 80_000), trade('transfer_out', 4, 0)]);
		expect(position.quantity).toBe(fromMicro(6_000_000));
		expect(position.costCents).toBe(48_000);
		expect(position.realizedCents).toBe(0);
	});
});

describe('parseSplitRatio', () => {
	it('reads ratios', () => {
		expect(parseSplitRatio('4:1')).toEqual([4, 1]);
		expect(parseSplitRatio(' 1 : 10 ')).toEqual([1, 10]);
		expect(parseSplitRatio('0:1')).toBeNull();
		expect(parseSplitRatio('4')).toBeNull();
		expect(parseSplitRatio(null)).toBeNull();
	});
});

describe('valuation', () => {
	it('compares the current value with the cost', () => {
		// 15 shares, cost 1.650 € · price 125,50 € → 1.882,50 € → +232,50 € → +14,09 %
		const position = positionFrom([
			trade('buy', 10, 100_000),
			trade('buy', 10, 120_000),
			trade('sell', 5, 65_000)
		]);
		expect(valuation(position, priceE4(1_255_000))).toEqual({
			valueCents: 188_250,
			gainCents: 23_250,
			gainBp: 1_409
		});
	});

	it('shows a loss', () => {
		// cost 1.000 € · value 10 × 87,65 € = 876,50 € → −123,50 € → −12,35 %
		expect(valuation(positionFrom([trade('buy', 10, 100_000)]), priceE4(876_500))).toEqual({
			valueCents: 87_650,
			gainCents: -12_350,
			gainBp: -1_235
		});
	});

	it('converts foreign prices with the ECB rate', () => {
		// 108,12 USD at 1 EUR = 1,0812 USD → 100,00 EUR
		expect(priceInEur(priceE4(1_081_200), 1_081_200)).toBe(priceE4(1_000_000));
		// 50,00 USD at 1,25 → 40,00 EUR
		expect(priceInEur(priceE4(500_000), 1_250_000)).toBe(priceE4(400_000));
		// 100,00 CHF at 0,9345 → 107,0091… → 107,0091 EUR
		expect(priceInEur(priceE4(1_000_000), 934_500)).toBe(priceE4(1_070_091));
	});
});

describe('completeTradeAmounts', () => {
	const q = (shares: number) => fromMicro(Math.round(shares * 1_000_000));

	it('calculates the total from quantity × price', () => {
		// 2,5 × 80,40 € = 201,00 €
		expect(
			completeTradeAmounts({ quantity: q(2.5), price: priceE4(804_000), amountCents: null })
		).toEqual({
			quantity: fromMicro(2_500_000),
			price: priceE4(804_000),
			amountCents: 20_100
		});
	});

	it('calculates the price from quantity and total', () => {
		// 201,00 € / 2,5 = 80,40 €
		expect(
			completeTradeAmounts({ quantity: q(2.5), price: null, amountCents: cents(20_100) })?.price
		).toBe(priceE4(804_000));
	});

	it('calculates the quantity from price and total (savings plan)', () => {
		// 50,00 € / 123,45 € = 0,405022 shares
		expect(
			completeTradeAmounts({
				quantity: null,
				price: priceE4(1_234_500),
				amountCents: cents(5_000)
			})?.quantity
		).toBe(fromMicro(405_022));
	});

	it('keeps a total the user typed (the bank rounds differently sometimes)', () => {
		expect(
			completeTradeAmounts({
				quantity: q(3),
				price: priceE4(333_333),
				amountCents: cents(10_000)
			})?.amountCents
		).toBe(10_000);
	});

	it('needs two of the three values', () => {
		expect(completeTradeAmounts({ quantity: q(1), price: null, amountCents: null })).toBeNull();
		expect(
			completeTradeAmounts({ quantity: null, price: null, amountCents: cents(100) })
		).toBeNull();
	});
});

describe('cashEffect', () => {
	it('is what leaves or reaches the cash account', () => {
		// buy 1.000 € + 1 € fee → −1.001 €
		expect(cashEffect(trade('buy', 10, 100_000, 100))).toBe(-100_100);
		// sell 650 € − 1 € fee − 25 € tax → +624 €
		expect(cashEffect(trade('sell', 5, 65_000, 100, 2_500))).toBe(62_400);
		// dividend 25,00 € − 6,60 € tax → +18,40 €
		expect(cashEffect(trade('dividend', null, 2_500, 0, 660))).toBe(1_840);
		expect(cashEffect(trade('fee', null, 390))).toBe(-390);
		expect(cashEffect(trade('split', null, 0, 0, 0, '2:1'))).toBe(0);
		expect(cashEffect(trade('transfer_in', 1, 100))).toBe(0);
	});
});

describe('tradeConflict', () => {
	const q = (shares: number) => fromMicro(Math.round(shares * 1_000_000));
	const typed = (quantity: number, price: number, amount: number) => ({
		quantity: q(quantity),
		price: priceE4(price),
		amountCents: cents(amount)
	});

	it('offers what each pair of the three values would give', () => {
		// 1 × 10,00 € is not 50,00 €: 10,00 € in total, 50,00 € per unit or 5 units
		expect(tradeConflict(typed(1, 100_000, 5_000))).toEqual({
			amountCents: 1_000,
			price: priceE4(500_000),
			quantity: q(5)
		});
	});

	it('accepts what differs only by rounding, as on a bank statement', () => {
		// 0,405022 × 123,45 € = 49,99997 € ≈ 50,00 €
		expect(tradeConflict(typed(0.405022, 1_234_500, 5_000))).toBeNull();
		// price rounded to cents: 3 × 33,33 € = 99,99 €, paid 100,00 €
		expect(tradeConflict(typed(3, 333_300, 10_000))).toBeNull();
		// 100.000 coins at 0,00234 €, typed as 0,0023 €: 230,00 € instead of 234,00 €
		expect(tradeConflict(typed(100_000, 23, 23_400))).toBeNull();
	});

	it('notices a total that contains the fees', () => {
		// 2 × 50,00 € = 100,00 €, typed 101,00 €
		expect(tradeConflict(typed(2, 500_000, 10_100))).not.toBeNull();
	});

	it('has nothing to ask as long as one value is missing', () => {
		expect(tradeConflict({ ...typed(1, 100_000, 5_000), amountCents: null })).toBeNull();
		expect(tradeConflict({ ...typed(1, 100_000, 5_000), price: null })).toBeNull();
		expect(tradeConflict({ ...typed(1, 100_000, 5_000), quantity: null })).toBeNull();
	});

	it('leaves out a pair that gives nothing usable', () => {
		// 0,01 € at 100.000 € per unit is less than the smallest unit of a security with 6 decimals
		expect(tradeConflict(typed(1, 1_000_000_000, 1))).toEqual({
			amountCents: 10_000_000,
			price: priceE4(100),
			quantity: null
		});
	});
});
