import type { de } from './de.ts';

export const en: typeof de = {
	defaults: {
		housing: 'Housing',
		rent: 'Rent',
		utilities: 'Utilities',
		electricity: 'Electricity',
		internetPhone: 'Internet & phone',
		food: 'Food',
		groceries: 'Groceries',
		eatingOut: 'Restaurants & delivery',
		mobility: 'Transport',
		fuel: 'Fuel',
		publicTransport: 'Bus & train',
		insurance: 'Insurance',
		leisure: 'Leisure',
		subscriptions: 'Subscriptions',
		health: 'Health',
		clothing: 'Clothing',
		gifts: 'Gifts',
		holidays: 'Holidays',
		other: 'Other',
		salary: 'Salary',
		sideIncome: 'Side income',
		interest: 'Interest',
		dividends: 'Dividends',
		refunds: 'Refunds',
		correction: 'Correction'
	},

	// Pages
	ownParent: 'A category cannot belong to itself.',
	parentGone: 'The parent category no longer exists.',
	twoLevels: 'There can be two levels at most.',
	sameKind: 'A category and its subcategories must all be income or all be expenses.',
	hasChildren: 'This category has subcategories itself, so it cannot become a subcategory.',
	notEditable: 'This category cannot be edited.',
	kindInUse:
		'There already are transactions, budgets, templates or standing orders for this category. Its type can no longer be changed. Add a new category for that.',
	notArchivable: 'This category cannot be archived.',
	otherTarget: 'Please choose a different category as target.',
	missing: 'Category not found.',
	systemNotMergeable: 'System categories cannot be merged.',
	mergeSameKind: 'Only categories of the same type can be merged.',
	mergeIntoChild: 'A category cannot be merged into its own subcategory.',
	interestTarget: (name: string | number) =>
		`The transactions in “${name}” count as interest for your taxes. That is why the target must be an empty category.`,
	interestChildren: (name: string | number) =>
		`“${name}” has subcategories that count as interest for your taxes. Please choose a main category as target.`,
	add: 'Add category',
	notFound: 'Category not found',
	targetNeeded: 'Please choose the target category.',
	mergeMenu: 'Merge …',
	new: 'New category',
	archivedHint: 'Archived: no longer offered, but old transactions keep it.',
	belongsTo: 'Belongs to',
	noParent: 'None (main category)',
	merge: 'Merge',
	mergeHint: (name: string | number) =>
		`All transactions of “${name}” move to the chosen category. “${name}” is then deleted. This cannot be undone.`,
	target: 'Target category'
};
