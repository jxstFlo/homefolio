// The amounts of a standing order or a savings plan: both show the same two pages (a list and
// a form), only the address and a few words differ.
import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { pendingBookings } from '#lib/db/schema.ts';
import { addDays, toIsoDate } from '#lib/dates.ts';
import { amountPerYear, changeOn, firstDueOnOrAfter } from '#lib/domain/amount-changes.ts';
import { firstDueDate, INTERVAL_LABELS, nextOccurrence } from '#lib/domain/recurring.ts';
import { isUuid } from '#lib/ids.ts';
import { getDb } from './db.ts';
import { fieldErrors, formFailure, formObject, zDate, zPositiveCents } from './forms.ts';
import {
	changesOf,
	deleteAmountChange,
	saveAmountChange,
	type AmountOwner
} from './services/amount-changes.ts';
import { getSecurity } from './services/portfolio.ts';
import { getRecurring } from './services/recurring.ts';
import { getSavingsPlan } from './services/savings-plans.ts';
import { t } from '#lib/i18n/amounts/index.ts';
import { t as commonTexts } from '#lib/i18n/common/index.ts';

export type AmountKind = 'order' | 'plan';

function find(kind: AmountKind, id: string) {
	const db = getDb();
	const today = toIsoDate();
	if (kind === 'order') {
		const item = getRecurring(db, id, today);
		if (!item) error(404, t.orderNotFound);
		const owner: AmountOwner = { recurringId: id };
		return { today, item, owner, name: item.name, base: `/dauerauftraege/${id}/betraege` };
	}
	const item = getSavingsPlan(db, id, today);
	if (!item) error(404, t.planNotFound);
	const owner: AmountOwner = { savingsPlanId: id };
	const name = getSecurity(db, item.securityId)?.name ?? commonTexts.savingsPlan;
	return { today, item, owner, name, base: `/depot/sparplaene/${id}/betraege` };
}

/** The list: planned amounts, the one that applies now and earlier ones, the latest first. */
export function loadAmounts(kind: AmountKind, id: string) {
	const { today, item, owner, name, base } = find(kind, id);
	const changes = changesOf(getDb(), owner);
	const current = changeOn(changes, today);
	const until = (index: number) =>
		index < changes.length ? addDays(changes[index].validFrom, -1) : null;
	return {
		kind,
		name,
		base,
		intervalLabel: INTERVAL_LABELS[item.interval],
		currentCents: item.amountCents,
		yearCents: item.active ? amountPerYear(item.amounts, item, today) : null,
		first: { amountCents: item.amounts.baseCents, isCurrent: !current, until: until(0) },
		changes: changes
			.map((change, index) => ({
				id: change.id,
				validFrom: change.validFrom,
				amountCents: change.amountCents,
				until: until(index + 1),
				state:
					change === current
						? ('current' as const)
						: change.validFrom > today
							? ('planned' as const)
							: ('past' as const)
			}))
			.reverse()
	};
}

/** The form for one planned amount (`changeId` = "neu" for a new one). */
export function loadAmountChange(kind: AmountKind, id: string, changeId: string) {
	const { today, item, owner, name, base } = find(kind, id);
	const changes = changesOf(getDb(), owner);
	const change = changeId === 'neu' ? null : changes.find((entry) => entry.id === changeId);
	if (change === undefined) error(404, t.notFound);

	// Suggestion: the next run that does not have a new amount yet.
	const firstDue = firstDueDate(item.interval, item.startDate, item.dayOfMonth);
	let suggestion = firstDueOnOrAfter(item, today);
	while (suggestion <= firstDue || changes.some((entry) => entry.validFrom === suggestion))
		suggestion = nextOccurrence(item.interval, suggestion, item.dayOfMonth);

	const waiting = getDb()
		.select({ dueDate: pendingBookings.dueDate })
		.from(pendingBookings)
		.where(eq(kind === 'order' ? pendingBookings.recurringId : pendingBookings.savingsPlanId, id))
		.all();
	return {
		kind,
		name,
		base,
		change: change && { validFrom: change.validFrom, amountCents: change.amountCents },
		suggestion,
		runs: {
			interval: item.interval,
			dayOfMonth: item.dayOfMonth,
			nextDueDate: item.nextDueDate
		},
		waiting: waiting.map((entry) => entry.dueDate).sort()
	};
}

const schema = z.object({ amount: zPositiveCents, validFrom: zDate });

export async function saveAmountForm(
	kind: AmountKind,
	id: string,
	changeId: string,
	request: Request
) {
	const { owner, base } = find(kind, id);
	const raw = formObject(await request.formData());
	const parsed = schema.safeParse(raw);
	if (!parsed.success) return formFailure(fieldErrors(parsed.error), raw);
	const result = saveAmountChange(getDb(), owner, {
		id: changeId === 'neu' ? undefined : changeId,
		validFrom: parsed.data.validFrom,
		amountCents: parsed.data.amount
	});
	if (!result.ok) return formFailure(result.errors, raw);
	redirect(303, `${base}?ok`);
}

export function removeAmount(kind: AmountKind, id: string, changeId: unknown): never {
	const { owner, base } = find(kind, id);
	if (isUuid(changeId) && changesOf(getDb(), owner).some((change) => change.id === changeId))
		deleteAmountChange(getDb(), changeId);
	redirect(303, `${base}?ok`);
}
