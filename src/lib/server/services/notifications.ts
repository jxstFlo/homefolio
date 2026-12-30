// Push notifications: which devices get them, what is worth a message, and that the same
// message is never sent twice. The sending itself is in src/lib/server/push/webpush.ts.
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { notificationLog, pushSubscriptions, recurring, transactions } from '#lib/db/schema.ts';
import { appIconPath } from '#lib/app-icon.ts';
import { formatDate, formatMonth, monthOf, toIsoDate } from '#lib/dates.ts';
import { uuidv7 } from '#lib/ids.ts';
import { formatCents, formatPercentBp, type Cents } from '#lib/money/index.ts';
import {
	generateVapidKeys,
	sendPush,
	type FetchLike,
	type PushSubscriptionKeys,
	type VapidKeys
} from '#lib/server/push/webpush.ts';
import { budgetOverview } from './budgets.ts';
import { endingSoon } from './interest.ts';
import { listPending } from './pending.ts';
import { listOpenWalletPayments } from './wallet-payments.ts';
import { inLanguage } from '../language.ts';
import { getSetting, setSetting } from '../settings.ts';
import { t as jobTexts } from '#lib/i18n/jobs/index.ts';
import { t } from '#lib/i18n/notifications/index.ts';

export interface Notification {
	kind: 'budget' | 'recurring' | 'interest' | 'backup' | 'test';
	/** Unique per message – the same key is only sent once. */
	key: string;
	title: string;
	body: string;
	/** Page that opens when the message is tapped. */
	url: string;
}

/** The key pair of this server; created the first time it is needed. */
export function vapidKeys(db: Db): VapidKeys {
	const stored = getSetting(db, 'vapid_keys');
	if (stored) return stored;
	const keys = generateVapidKeys();
	setSetting(db, 'vapid_keys', keys);
	return keys;
}

export function savePushSubscription(
	db: Db,
	subscription: PushSubscriptionKeys,
	deviceLabel: string | null,
	now: Date = new Date()
): void {
	db.insert(pushSubscriptions)
		.values({
			id: uuidv7(now.getTime()),
			...subscription,
			deviceLabel,
			createdAt: now.toISOString()
		})
		.onConflictDoUpdate({
			target: pushSubscriptions.endpoint,
			set: { p256dh: subscription.p256dh, auth: subscription.auth, deviceLabel }
		})
		.run();
}

export function removePushSubscription(db: Db, endpoint: string): void {
	db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
}

export function hasPushSubscription(db: Db, endpoint: string): boolean {
	return (
		db
			.select({ id: pushSubscriptions.id })
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.endpoint, endpoint))
			.get() !== undefined
	);
}

export function countPushDevices(db: Db): number {
	return db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).all().length;
}

/** Number shown on the app icon: bookings and payments that wait for the user. */
export function badgeCount(db: Db): number {
	return listPending(db).length + listOpenWalletPayments(db).length;
}

/** Budgets that reached 80 % or 100 % this month (one message per budget, level and month). */
export function budgetNotifications(db: Db, today: string): Notification[] {
	const month = monthOf(today);
	return budgetOverview(db, month, today)
		.filter((budget) => budget.level !== 'ok')
		.map((budget) => {
			const over = budget.level === 'over';
			const used = budget.usedBp === null ? '' : ` (${formatPercentBp(budget.usedBp)})`;
			return {
				kind: 'budget' as const,
				key: `${budget.id}:${month}:${budget.level}`,
				title: over
					? budget.remainingCents < 0
						? t.budgetOver(budget.categoryName)
						: t.budgetUsedUp(budget.categoryName)
					: t.budgetAlmost(budget.categoryName),
				body: over
					? `${t.spentOf(formatCents(budget.spentCents), formatCents(budget.availableCents))}${used} – ${formatMonth(month)}.`
					: `${t.left(formatCents(budget.remainingCents))}${used}.`,
				url: '/budgets'
			};
		});
}

/** Standing orders of today: what was booked and what waits for confirmation (once a day). */
export function recurringNotifications(db: Db, today: string): Notification[] {
	const pending = listPending(db).filter((entry) => entry.dueDate <= today);
	const booked = db
		.select({
			name: recurring.name,
			amountCents: transactions.amountCents,
			createdAt: transactions.createdAt
		})
		.from(transactions)
		.innerJoin(recurring, eq(recurring.id, transactions.recurringId))
		.where(and(eq(transactions.date, today), isNull(transactions.deletedAt)))
		.all()
		// booked today in German time: the job runs shortly after midnight, in UTC that is yesterday
		.filter((row) => toIsoDate(new Date(row.createdAt)) >= today)
		// a transfer has two rows; show the outgoing side once
		.filter((row, index, rows) => rows.findIndex((other) => other.name === row.name) === index);
	if (pending.length === 0 && booked.length === 0) return [];
	const parts: string[] = [];
	if (booked.length > 0) {
		parts.push(
			t.booked(
				booked
					.map((row) => `${row.name} ${formatCents(Math.abs(row.amountCents) as Cents)}`)
					.join(', ')
			)
		);
	}
	if (pending.length > 0) {
		parts.push(pending.length === 1 ? t.oneWaiting(pending[0].name) : t.waiting(pending.length));
	}
	return [
		{
			kind: 'recurring',
			key: today,
			title: t.ordersToday,
			body: parts.join(' '),
			url: pending.length > 0 ? '/dauerauftraege' : '/buchungen'
		}
	];
}

/** How long before the end of a promotional rate or a fixed deposit the message comes. */
const ENDING_DAYS = 14;

/** Promotional rates and fixed deposits that end within two weeks (one message each). */
export function interestNotifications(db: Db, today: string): Notification[] {
	return endingSoon(db, today, ENDING_DAYS).map((item) => ({
		kind: 'interest' as const,
		// a new end date is worth a new message
		key: `${item.id}:${item.date}`,
		...(item.kind === 'promo'
			? {
					title: t.promoEnds(formatDate(item.date)),
					body: t.promoText(
						item.accountName,
						formatPercentBp(item.rateBp),
						formatDate(item.date),
						formatPercentBp(item.nextRateBp)
					),
					url: `/konten/${item.accountId}/zinsen`
				}
			: {
					title: t.depositEnds(formatDate(item.date)),
					body: t.depositText(item.accountName, formatCents(item.totalCents)),
					url: `/konten/${item.accountId}`
				})
	}));
}

/** Messages that could not be noted in the database (disk full) – so they are not repeated. */
const sentUnrecorded = new Set<string>();

function alreadySent(db: Db, notification: Notification): boolean {
	if (sentUnrecorded.has(`${notification.kind}:${notification.key}`)) return true;
	return (
		db
			.select({ id: notificationLog.id })
			.from(notificationLog)
			.where(
				and(eq(notificationLog.kind, notification.kind), eq(notificationLog.key, notification.key))
			)
			.get() !== undefined
	);
}

function markSent(db: Db, notification: Notification, now: Date): void {
	try {
		db.insert(notificationLog)
			.values({
				id: uuidv7(now.getTime()),
				kind: notification.kind,
				key: notification.key,
				sentAt: now.toISOString()
			})
			.onConflictDoNothing()
			.run();
	} catch (error) {
		// a full disk must not silence the warning about the failed backup
		console.error('[push] message could not be noted:', error);
		sentUnrecorded.add(`${notification.kind}:${notification.key}`);
	}
}

export interface SendOptions {
	/** Address of the app (identifies the sender to the push service). */
	origin: string;
	fetchImpl?: FetchLike;
	now?: Date;
}

/** Sends to every registered device; devices that unsubscribed are removed. */
export async function broadcast(
	db: Db,
	notification: Notification,
	options: SendOptions
): Promise<number> {
	const devices = db.select().from(pushSubscriptions).all();
	if (devices.length === 0) return 0;
	const keys = vapidKeys(db);
	const payload = {
		title: notification.title,
		body: notification.body,
		url: notification.url,
		tag: `${notification.kind}:${notification.key}`,
		badge: badgeCount(db),
		icon: appIconPath(getSetting(db, 'app_icon'), 'icon-192.png')
	};
	let sent = 0;
	for (const device of devices) {
		const result = await sendPush(device, payload, keys, options.origin, options.fetchImpl);
		if (result === 'gone') removePushSubscription(db, device.endpoint);
		if (result === 'sent') sent++;
	}
	return sent;
}

type RunOptions = SendOptions & { includeRecurring?: boolean; extra?: Notification[] };

/**
 * Checks what is worth a message and sends everything new. Runs every 15 minutes and right
 * after a booking. Without registered devices nothing is marked as sent. Always in the language of
 * the settings: the booking may come from a page that is still open in the other one.
 */
export function runNotifications(db: Db, today: string, options: RunOptions): Promise<string> {
	return inLanguage(getSetting(db, 'language'), () => sendWhatIsNew(db, today, options));
}

async function sendWhatIsNew(db: Db, today: string, options: RunOptions): Promise<string> {
	if (countPushDevices(db) === 0) return jobTexts.noDevice;
	const now = options.now ?? new Date();
	// `extra` first: a failed backup is more urgent than a budget
	const candidates: Notification[] = [...(options.extra ?? [])];
	if (getSetting(db, 'push_budget_enabled')) candidates.push(...budgetNotifications(db, today));
	if (options.includeRecurring !== false && getSetting(db, 'push_recurring_enabled')) {
		candidates.push(...recurringNotifications(db, today));
	}
	// like the standing orders: in the morning, not in the middle of the night
	if (options.includeRecurring !== false && getSetting(db, 'push_interest_enabled')) {
		candidates.push(...interestNotifications(db, today));
	}
	let sent = 0;
	for (const notification of candidates) {
		if (alreadySent(db, notification)) continue;
		// mark first: a slow push service must not lead to the same message twice
		markSent(db, notification, now);
		if ((await broadcast(db, notification, options)) > 0) sent++;
	}
	return sent === 0 ? jobTexts.nothingNew : jobTexts.sent(sent);
}
