/**
 * Invented demo household for development and screenshots. Every name and amount here is made up.
 * The names are in the language of the household, the categories are the ones of the app.
 */
import type { Db } from '../src/lib/db/client.ts';
import { categories } from '../src/lib/db/schema.ts';
import { addDays, addMonths, monthOf } from '../src/lib/dates.ts';
import { storedName, type DefaultCategoryKey } from '../src/lib/domain/categories.ts';
import type { Language } from '../src/lib/i18n/language.ts';
import { cents, fromMicro, units, type Cents } from '../src/lib/money/index.ts';
import { priceE4 } from '../src/lib/money/price.ts';
import { quantityFromTotal } from '../src/lib/money/price.ts';
import { createAccount, createBank, setValuation } from '../src/lib/server/services/accounts.ts';
import { createBudget } from '../src/lib/server/services/budgets.ts';
import { seedDefaultCategories } from '../src/lib/server/services/categories.ts';
import { inLanguage } from '../src/lib/server/language.ts';
import { runAccountAutomation } from '../src/lib/server/services/account-automation.ts';
import { saveRate, setMaturityDate } from '../src/lib/server/services/interest.ts';
import { createGoal } from '../src/lib/server/services/goals.ts';
import {
	getPriceLink,
	savePriceLink,
	saveQuantityChange
} from '../src/lib/server/services/asset-prices.ts';
import {
	createSecurity,
	createTrade,
	transferHolding,
	setFxRate,
	setPrice
} from '../src/lib/server/services/portfolio.ts';
import { setIndexKey } from '../src/lib/server/services/fund-data.ts';
import { saveAmountChange } from '../src/lib/server/services/amount-changes.ts';
import { saveRebalancing } from '../src/lib/server/services/rebalancing.ts';
import { createRecurring, runRecurring } from '../src/lib/server/services/recurring.ts';
import { createSavingsPlan } from '../src/lib/server/services/savings-plans.ts';
import { rebuildSnapshots } from '../src/lib/server/services/snapshots.ts';
import { saveBankTaxYear } from '../src/lib/server/services/tax-settings.ts';
import { createTemplate } from '../src/lib/server/services/templates.ts';
import { createTransaction } from '../src/lib/server/services/transactions.ts';
import { setSetting } from '../src/lib/server/settings.ts';

const NAMES = {
	de: {
		savingsBank: 'Stadtsparkasse',
		directBank: 'Direktbank',
		broker: 'Neobroker',
		checking: 'Girokonto',
		card: 'Kreditkarte',
		savings: 'Tagesgeld',
		cash: 'Bargeld',
		depot: 'Depot',
		car: 'Auto',
		purchasePrice: 'Kaufpreis',
		salary: 'Gehalt',
		employer: 'Beispiel GmbH',
		rent: 'Miete',
		landlord: 'Hausverwaltung Muster',
		power: 'Strom',
		utility: 'Stadtwerke',
		internet: 'Internet',
		provider: 'Netzanbieter',
		streaming: 'Streaming',
		streamingService: 'Streamingdienst',
		music: 'Musik-Abo',
		musicService: 'Musikdienst',
		saving: 'Sparrate',
		deposit: 'Festgeld',
		market: 'Frischmarkt',
		discounter: 'Discounter',
		organic: 'Biomarkt',
		pizzeria: 'Pizzeria Roma',
		cafe: 'Café Mitte',
		fuel: 'Tankstelle',
		cinema: 'Kino',
		pool: 'Schwimmbad',
		books: 'Buchladen',
		fashion: 'Modehaus',
		pharmacy: 'Apotheke',
		bakery: 'Bäckerei',
		weekly: 'Wocheneinkauf',
		coffee: 'Kaffee',
		baker: 'Bäcker',
		world: 'Welt-Aktien ETF (Demo)',
		bonds: 'Euro-Anleihen ETF (Demo)',
		gold: 'Goldmünzen',
		coinDealer: 'Münzhändler',
		exchange: 'Krypto-Börse',
		hardware: 'Hardware-Wallet',
		toHardware: 'Auf das Hardware-Wallet',
		emergency: 'Notgroschen',
		netWorth: 'Nettovermögen 50.000 €'
	},
	en: {
		savingsBank: 'City Bank',
		directBank: 'Direct Bank',
		broker: 'Online Broker',
		checking: 'Checking account',
		card: 'Credit card',
		savings: 'Savings account',
		cash: 'Cash',
		depot: 'Portfolio',
		car: 'Car',
		purchasePrice: 'Purchase price',
		salary: 'Salary',
		employer: 'Example Ltd',
		rent: 'Rent',
		landlord: 'Sample Property Management',
		power: 'Electricity',
		utility: 'City Utilities',
		internet: 'Internet',
		provider: 'Network provider',
		streaming: 'Streaming',
		streamingService: 'Streaming service',
		music: 'Music subscription',
		musicService: 'Music service',
		saving: 'Monthly savings',
		deposit: 'Fixed deposit',
		market: 'Fresh Market',
		discounter: 'Discount Store',
		organic: 'Organic Shop',
		pizzeria: 'Pizzeria Roma',
		cafe: 'Corner Café',
		fuel: 'Petrol Station',
		cinema: 'Cinema',
		pool: 'Swimming Pool',
		books: 'Bookshop',
		fashion: 'Fashion Store',
		pharmacy: 'Pharmacy',
		bakery: 'Bakery',
		weekly: 'Weekly shopping',
		coffee: 'Coffee',
		baker: 'Bakery',
		world: 'World Equity ETF (Demo)',
		bonds: 'Euro Bond ETF (Demo)',
		gold: 'Gold coins',
		coinDealer: 'Coin dealer',
		exchange: 'Crypto exchange',
		hardware: 'Hardware wallet',
		toHardware: 'To the hardware wallet',
		emergency: 'Emergency fund',
		netWorth: 'Net worth €50,000'
	}
} satisfies Record<Language, object>;

/** Small deterministic random generator, so the demo looks the same every time. */
function random(seed: number) {
	let state = seed;
	return () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
		return state / 2_147_483_648;
	};
}

/** Fills a fresh database with the invented household; the app then speaks this language, too. */
export function createDemoData(db: Db, today: string, language: Language): void {
	setSetting(db, 'language', language);
	inLanguage(language, () => createHousehold(db, today, NAMES[language]));
}

function createHousehold(db: Db, today: string, names: (typeof NAMES)[Language]): void {
	seedDefaultCategories(db);
	const all = db.select().from(categories).all();
	const category = (key: DefaultCategoryKey) => {
		const found = all.find((entry) => entry.name === storedName(key));
		if (!found) throw new Error(`No category ${key}`);
		return found.id;
	};
	const start = addMonths(today, -6).slice(0, 8) + '01';
	const rnd = random(42);
	const between = (min: number, max: number): Cents =>
		cents(Math.round((min + rnd() * (max - min)) * 100));

	const savingsBank = createBank(db, { name: names.savingsBank, short: 'SK', color: '#e5383b' });
	const directBank = createBank(db, { name: names.directBank, short: 'DB', color: '#f08c00' });
	const broker = createBank(db, { name: names.broker, short: 'NB', color: '#1f2937' });

	const giro = createAccount(db, {
		name: names.checking,
		bankId: savingsBank,
		type: 'checking',
		openingBalanceCents: cents(240_000),
		openingDate: start,
		includeInNetWorth: true
	});
	const card = createAccount(db, {
		name: names.card,
		bankId: savingsBank,
		type: 'credit_card',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	const savings = createAccount(db, {
		name: names.savings,
		bankId: directBank,
		type: 'savings',
		openingBalanceCents: cents(650_000),
		openingDate: start,
		includeInNetWorth: true
	});
	const cash = createAccount(db, {
		name: names.cash,
		bankId: null,
		type: 'cash',
		openingBalanceCents: cents(8_000),
		openingDate: start,
		includeInNetWorth: true
	});
	const depot = createAccount(db, {
		name: names.depot,
		bankId: broker,
		type: 'brokerage',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	const car = createAccount(db, {
		name: names.car,
		bankId: null,
		type: 'asset',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	setValuation(db, car, start, cents(1_450_000), names.purchasePrice);
	setValuation(db, car, addDays(today, -20), cents(1_380_000), null);
	setSetting(db, 'default_account_id', giro);
	setSetting(db, 'price_fetch_enabled', false);

	// Standing orders: booked from the start date by the same mechanism the nightly job uses.
	const monthly = (name: string, amount: number, day: number, extra: object) =>
		createRecurring(db, {
			name,
			type: 'expense',
			accountId: giro,
			toAccountId: null,
			amountCents: cents(amount),
			categoryId: null,
			payee: null,
			interval: 'monthly',
			dayOfMonth: day,
			startDate: addDays(start, day - 1),
			endDate: null,
			isSubscription: false,
			cancelByDate: null,
			active: true,
			...extra
		});
	monthly(names.salary, 315_000, 28, {
		type: 'income',
		categoryId: category('salary'),
		payee: names.employer
	});
	monthly(names.rent, 92_000, 1, { categoryId: category('rent'), payee: names.landlord });
	monthly(names.power, 6_400, 5, { categoryId: category('electricity'), payee: names.utility });
	monthly(names.internet, 3_999, 10, {
		categoryId: category('internetPhone'),
		payee: names.provider
	});
	const streaming = monthly(names.streaming, 1_399, 15, {
		categoryId: category('subscriptions'),
		payee: names.streamingService,
		isSubscription: true
	});
	monthly(names.music, 1_099, 18, {
		categoryId: category('subscriptions'),
		payee: names.musicService,
		isSubscription: true,
		cancelByDate: addDays(today, 12)
	});
	monthly(names.saving, 30_000, 2, {
		type: 'transfer',
		toAccountId: savings,
		payee: null
	});
	runRecurring(db, today, true);
	saveAmountChange(
		db,
		{ recurringId: streaming },
		{ validFrom: addMonths(today.slice(0, 8) + '01', 2), amountCents: cents(1_599) }
	);

	// Tagesgeld: monthly interest; the bank lowers the rate in the middle of this month.
	saveRate(db, savings, { validFrom: start, validUntil: null, rateBp: 250 }, start);
	const change = `${monthOf(today)}-15`;
	saveRate(db, savings, { validFrom: change, validUntil: null, rateBp: 200 }, start);
	// Festgeld that ends soon.
	const deposit = createAccount(db, {
		name: names.deposit,
		bankId: directBank,
		type: 'fixed_deposit',
		openingBalanceCents: cents(500_000),
		openingDate: addDays(today, -160),
		includeInNetWorth: true
	});
	const opened = addDays(today, -160);
	saveRate(db, deposit, { validFrom: opened, validUntil: null, rateBp: 310 }, opened);
	setMaturityDate(db, deposit, addDays(today, 21), opened);
	runAccountAutomation(db, today);

	// Everyday spending.
	const everyday: {
		key: DefaultCategoryKey;
		payee: string[];
		min: number;
		max: number;
		per: number;
	}[] = [
		{
			key: 'groceries',
			payee: [names.market, names.discounter, names.organic],
			min: 12,
			max: 85,
			per: 9
		},
		{
			key: 'eatingOut',
			payee: [names.pizzeria, names.cafe],
			min: 9,
			max: 48,
			per: 3
		},
		{ key: 'fuel', payee: [names.fuel], min: 45, max: 75, per: 2 },
		{ key: 'leisure', payee: [names.cinema, names.pool, names.books], min: 8, max: 40, per: 3 },
		{ key: 'clothing', payee: [names.fashion], min: 25, max: 90, per: 1 },
		{ key: 'health', payee: [names.pharmacy], min: 6, max: 30, per: 1 }
	];
	for (let month = 0; month <= 6; month++) {
		const monthStart = addMonths(start, month);
		for (const entry of everyday) {
			for (let i = 0; i < entry.per; i++) {
				const date = addDays(monthStart, Math.floor(rnd() * 28));
				if (date > today) continue;
				const payee = entry.payee[Math.floor(rnd() * entry.payee.length)];
				const useCard = entry.key === 'clothing' || entry.key === 'eatingOut';
				createTransaction(db, {
					type: 'expense',
					accountId: useCard ? card : giro,
					date,
					amountCents: between(entry.min, entry.max),
					categoryId: category(entry.key),
					payee,
					source: 'manual'
				});
			}
		}
		const bakery = addDays(monthStart, 3);
		if (bakery <= today) {
			createTransaction(db, {
				type: 'expense',
				accountId: cash,
				date: bakery,
				amountCents: cents(420),
				categoryId: category('groceries'),
				payee: names.bakery,
				source: 'quick'
			});
		}
	}
	createTransaction(db, {
		type: 'expense',
		accountId: giro,
		date: addDays(today, -1),
		amountCents: cents(2_340),
		categoryId: category('groceries'),
		payee: names.market,
		note: names.weekly
	});
	createTransaction(db, {
		type: 'expense',
		accountId: giro,
		date: today,
		amountCents: cents(350),
		categoryId: category('eatingOut'),
		payee: names.cafe,
		source: 'template'
	});

	for (const [key, amount] of [
		['groceries', 45_000],
		['eatingOut', 12_000],
		['leisure', 10_000],
		['fuel', 13_000],
		['clothing', 6_000]
	] as const) {
		createBudget(
			db,
			{ categoryId: category(key), amountCents: cents(amount), rollover: false },
			monthOf(start)
		);
	}

	createTemplate(db, {
		name: names.coffee,
		type: 'expense',
		accountId: null,
		categoryId: category('eatingOut'),
		amountCents: cents(350),
		payee: names.cafe
	});
	createTemplate(db, {
		name: names.baker,
		type: 'expense',
		accountId: cash,
		categoryId: category('groceries'),
		amountCents: cents(420),
		payee: names.bakery
	});

	// Depot: two invented funds with a price history and monthly purchases.
	const world = createSecurity(db, {
		name: names.world,
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	});
	const bonds = createSecurity(db, {
		name: names.bonds,
		isin: null,
		symbol: null,
		kind: 'etf',
		currency: 'EUR',
		priceFetch: false
	});
	// look-through: the bundled index data of a world index and of euro government bonds
	setIndexKey(db, world, 'msci-world');
	setIndexKey(db, bonds, 'euro-government-bonds');
	let worldPrice = 96;
	let bondPrice = 48;
	for (let day = start; day <= today; day = addDays(day, 1)) {
		worldPrice *= 1 + (rnd() - 0.46) * 0.012;
		bondPrice *= 1 + (rnd() - 0.48) * 0.003;
		setPrice(db, world, day, priceE4(Math.round(worldPrice * 10_000)), 'manual');
		setPrice(db, bonds, day, priceE4(Math.round(bondPrice * 10_000)), 'manual');
	}

	// The Vorabpauschale needs the first price of the year (January until the first purchase).
	const newYear = `${today.slice(0, 4)}-01-01`;
	for (let day = newYear; day < start; day = addDays(day, 1)) {
		setPrice(db, world, day, priceE4(910_000), 'manual');
		setPrice(db, bonds, day, priceE4(476_000), 'manual');
	}

	// An asset linked to the price of gold: 2 ounces 999.9 (prices and rates are invented)
	const coins = createAccount(db, {
		name: names.gold,
		bankId: null,
		type: 'asset',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	savePriceLink(db, coins, {
		source: 'gold',
		ticker: null,
		currency: 'USD',
		quantity: units(2),
		unit: 'oz',
		priceUnit: 'oz',
		finenessE4: 9999,
		premiumBp: 0
	});
	saveQuantityChange(db, coins, null, {
		date: addDays(today, -40),
		quantity: units(1),
		note: names.coinDealer
	});
	const goldSecurity = getPriceLink(db, coins)!.securityId;
	let goldPrice = 2_550;
	let usdRate = 1.08;
	for (let day = start; day <= today; day = addDays(day, 1)) {
		goldPrice *= 1 + (rnd() - 0.47) * 0.01;
		usdRate *= 1 + (rnd() - 0.5) * 0.002;
		setPrice(db, goldSecurity, day, priceE4(Math.round(goldPrice * 10_000)), 'manual');
		setFxRate(db, day, 'USD', Math.round(usdRate * 1_000_000));
	}
	const priceAt = (security: string, date: string) => {
		const row = db.$client
			.prepare('select close_e4 from prices where security_id = ? and date <= ? order by date desc')
			.get(security, date) as { close_e4: number } | undefined;
		return row?.close_e4 ?? 0;
	};
	const buy = (security: string, date: string, amount: number) => {
		const price = priceE4(priceAt(security, date));
		createTrade(db, {
			accountId: depot,
			securityId: security,
			date,
			type: 'buy',
			quantity: quantityFromTotal(cents(amount), price),
			price,
			amountCents: cents(amount),
			feesCents: cents(100),
			taxesCents: cents(0),
			splitRatio: null,
			note: null,
			cashAccountId: giro
		});
	};
	buy(world, addDays(start, 4), 400_000);
	buy(bonds, addDays(start, 4), 150_000);
	createSavingsPlan(db, {
		accountId: depot,
		securityId: world,
		amountCents: cents(20_000),
		interval: 'monthly',
		dayOfMonth: 3,
		startDate: addDays(addMonths(today.slice(0, 8) + '01', 1), 2),
		endDate: null,
		fundingAccountId: giro,
		active: true
	});
	for (let month = 1; month <= 6; month++) {
		const date = addDays(addMonths(start, month), 2);
		if (date <= today) buy(world, date, 20_000);
	}

	// Crypto: an exchange and a hardware wallet (prices are invented)
	const exchange = createAccount(db, {
		name: names.exchange,
		bankId: null,
		type: 'crypto_wallet',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	const hardware = createAccount(db, {
		name: names.hardware,
		bankId: null,
		type: 'crypto_wallet',
		openingBalanceCents: cents(0),
		openingDate: start,
		includeInNetWorth: true
	});
	const bitcoin = createSecurity(db, {
		name: 'Bitcoin (Demo)',
		isin: null,
		symbol: null,
		kind: 'crypto',
		currency: 'EUR',
		priceFetch: false
	});
	const ether = createSecurity(db, {
		name: 'Ethereum (Demo)',
		isin: null,
		symbol: null,
		kind: 'crypto',
		currency: 'EUR',
		priceFetch: false,
		quantityDecimals: 18
	});
	let btcPrice = 58_000;
	let ethPrice = 2_400;
	for (let day = start; day <= today; day = addDays(day, 1)) {
		btcPrice *= 1 + (rnd() - 0.47) * 0.03;
		ethPrice *= 1 + (rnd() - 0.48) * 0.035;
		setPrice(db, bitcoin, day, priceE4(Math.round(btcPrice * 10_000)), 'manual');
		setPrice(db, ether, day, priceE4(Math.round(ethPrice * 10_000)), 'manual');
	}
	const coinTrade = (input: {
		account: string;
		security: string;
		date: string;
		type: 'buy' | 'fee';
		/** Millionths of a coin. */
		micro: number;
		amount: number;
		fees?: number;
	}) =>
		createTrade(db, {
			accountId: input.account,
			securityId: input.security,
			date: input.date,
			type: input.type,
			quantity: fromMicro(input.micro),
			price: null,
			amountCents: input.type === 'fee' ? null : cents(input.amount),
			feesCents: cents(input.fees ?? 0),
			taxesCents: cents(0),
			splitRatio: null,
			note: null,
			cashAccountId: input.type === 'fee' ? null : giro
		});
	const coinDay = addDays(start, 10);
	const btcAmount = Math.round(priceAt(bitcoin, coinDay) * 0.05) / 10_000; // 0.05 BTC
	coinTrade({
		account: exchange,
		security: bitcoin,
		date: coinDay,
		type: 'buy',
		micro: 50_000,
		amount: Math.round(btcAmount * 100),
		fees: 150
	});
	const ethAmount = Math.round(priceAt(ether, coinDay) * 0.75) / 10_000; // 0.75 ETH
	coinTrade({
		account: exchange,
		security: ether,
		date: coinDay,
		type: 'buy',
		micro: 750_000,
		amount: Math.round(ethAmount * 100),
		fees: 120
	});
	// to the hardware wallet, with a network fee in BTC
	const moveDay = addDays(coinDay, 14);
	transferHolding(db, {
		fromAccountId: exchange,
		toAccountId: hardware,
		securityId: bitcoin,
		date: moveDay,
		quantity: fromMicro(49_900),
		note: names.toHardware
	});
	coinTrade({
		account: exchange,
		security: bitcoin,
		date: moveDay,
		type: 'fee',
		micro: 100,
		amount: 0
	});

	// Taxes: two Freistellungsaufträge (tax allowances)
	const taxYear = Number(today.slice(0, 4));
	saveBankTaxYear(db, directBank, taxYear, {
		allowanceCents: cents(30_000),
		otherIncomeCents: cents(0)
	});
	saveBankTaxYear(db, broker, taxYear, {
		allowanceCents: cents(70_000),
		otherIncomeCents: cents(0)
	});

	createGoal(db, {
		name: names.emergency,
		targetCents: cents(1_000_000),
		targetDate: null,
		accountIds: [savings]
	});
	createGoal(db, {
		name: names.netWorth,
		targetCents: cents(5_000_000),
		targetDate: `${Number(today.slice(0, 4)) + 3}-12-31`,
		accountIds: []
	});

	// goals for the rebalancing calculator
	saveRebalancing(db, {
		targets: [
			{ securityId: world, targetBp: 5_500 },
			{ securityId: bitcoin, targetBp: 2_000 },
			{ securityId: bonds, targetBp: 1_500 },
			{ securityId: ether, targetBp: 1_000 }
		],
		toleranceBp: 300,
		minOrderCents: cents(2_500),
		wholeUnits: false
	});

	rebuildSnapshots(db, today);
}
