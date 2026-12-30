import { asc, eq } from 'drizzle-orm';
import type { Db } from '#lib/db/client.ts';
import { goals } from '#lib/db/schema.ts';
import { goalStatus, monthlyRate, type GoalStatus } from '#lib/domain/goals.ts';
import { uuidv7 } from '#lib/ids.ts';
import { cents, type Cents } from '#lib/money/index.ts';
import { listAccounts } from './accounts.ts';
import { enteredFlows } from './changes.ts';
import { accountValues } from './networth.ts';
import { ensureSnapshots, netWorthSeries } from './snapshots.ts';

export interface GoalInput {
	name: string;
	targetCents: Cents;
	targetDate: string | null;
	/** Accounts the goal is measured on; empty = the whole net worth. */
	accountIds: string[];
}

export interface Goal extends GoalInput {
	id: string;
}

function fromRow(row: typeof goals.$inferSelect): Goal {
	let accountIds: string[] = [];
	try {
		const parsed: unknown = row.accountIds ? JSON.parse(row.accountIds) : [];
		if (Array.isArray(parsed))
			accountIds = parsed.filter((id): id is string => typeof id === 'string');
	} catch {
		accountIds = [];
	}
	return {
		id: row.id,
		name: row.name,
		targetCents: row.targetCents,
		targetDate: row.targetDate,
		accountIds
	};
}

const toRow = (input: GoalInput) => ({
	name: input.name,
	targetCents: input.targetCents,
	targetDate: input.targetDate,
	accountIds: input.accountIds.length > 0 ? JSON.stringify(input.accountIds) : null
});

export function listGoals(db: Db): Goal[] {
	return db.select().from(goals).orderBy(asc(goals.createdAt)).all().map(fromRow);
}

export function getGoal(db: Db, id: string): Goal | undefined {
	const row = db.select().from(goals).where(eq(goals.id, id)).get();
	return row ? fromRow(row) : undefined;
}

export function createGoal(db: Db, input: GoalInput): string {
	const id = uuidv7();
	db.insert(goals)
		.values({ id, ...toRow(input), createdAt: new Date().toISOString() })
		.run();
	return id;
}

export function updateGoal(db: Db, id: string, input: GoalInput): void {
	db.update(goals).set(toRow(input)).where(eq(goals.id, id)).run();
}

export function deleteGoal(db: Db, id: string): void {
	db.delete(goals).where(eq(goals.id, id)).run();
}

export interface GoalOverview extends Goal, GoalStatus {
	currentCents: Cents;
	monthlyRateCents: Cents | null;
	accountNames: string[];
}

/** All goals with their current value, progress and forecast at the current savings rate. */
export function goalOverview(db: Db, today: string): GoalOverview[] {
	const all = listGoals(db);
	if (all.length === 0) return [];
	ensureSnapshots(db, today);
	const values = accountValues(db, today);
	const accounts = listAccounts(db, { includeArchived: true });
	return all.map((goal) => {
		const linked = accounts.filter((account) => goal.accountIds.includes(account.id));
		const scope =
			goal.accountIds.length > 0 ? linked : accounts.filter((account) => account.includeInNetWorth);
		const current = cents(scope.reduce((sum, account) => sum + (values.get(account.id) ?? 0), 0));
		const series = netWorthSeries(
			db,
			goal.accountIds.length > 0 ? linked.map((a) => a.id) : undefined
		);
		// today's point always uses the live value
		const history = [
			...series.filter((point) => point.date < today),
			{ date: today, valueCents: current }
		];
		const rate = monthlyRate(
			history,
			today,
			enteredFlows(
				db,
				scope.map((account) => account.id),
				today
			)
		);
		return {
			...goal,
			currentCents: current,
			monthlyRateCents: rate,
			accountNames: linked.map((account) => account.name),
			...goalStatus({
				currentCents: current,
				targetCents: goal.targetCents,
				monthlyRateCents: rate,
				today,
				targetDate: goal.targetDate
			})
		};
	});
}
