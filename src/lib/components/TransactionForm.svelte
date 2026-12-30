<script lang="ts">
	import { t as commonTexts } from '#lib/i18n/common/index.ts';
	import { t } from '#lib/i18n/bookings/index.ts';
	import { t as navigationTexts } from '#lib/i18n/navigation/index.ts';
	import { t as feedbackTexts } from '#lib/i18n/feedback/index.ts';
	import { applyAction, enhance, type SubmitFunction } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { formatDateWeekday, implausibleDate, isPlausibleDate } from '#lib/dates.ts';
	import { rankPayees, type PayeeStat } from '#lib/domain/payees.ts';
	import { t as formTexts } from '#lib/i18n/forms/index.ts';
	import { uuidv7 } from '#lib/ids.ts';
	import { enqueue, type OutboxEntry } from '#lib/offline/outbox.ts';
	import {
		decimalSign,
		evaluateAmount,
		formatCents,
		hasOperator,
		isOperator,
		MAX_AMOUNT_CENTS,
		parseCents,
		sumCents,
		typeOnPad,
		type Cents
	} from '#lib/money/index.ts';
	import { BEFORE_LOCK_EVENT } from '#lib/ui/app-lock.ts';
	import { keepDraft, takeDraft } from '#lib/ui/booking-draft.ts';
	import { formSubmit, isUnreachable, toastError } from '#lib/ui/forms.ts';
	import { getSheetContext, openSheet } from '#lib/ui/sheets.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { CONTROL_COLOR, CONTROL_FILL, type BookingType } from '#lib/ui/type-color.ts';
	import { onDestroy, onMount, tick } from 'svelte';
	import Button from './ui/Button.svelte';
	import CalcPad from './ui/CalcPad.svelte';
	import ChoiceGrid from './ui/ChoiceGrid.svelte';
	import DockPanel from './ui/DockPanel.svelte';
	import FieldRow from './ui/FieldRow.svelte';
	import Icon from './ui/Icon.svelte';
	import IconBadge from './ui/IconBadge.svelte';
	import List from './ui/List.svelte';
	import Picker from './ui/Picker.svelte';
	import Segmented from './ui/Segmented.svelte';
	import TextField from './ui/TextField.svelte';

	interface Category {
		id: string;
		name: string;
		path: string;
		kind: 'income' | 'expense';
		color: string;
		icon: string;
	}

	interface Values {
		id: string;
		type: BookingType;
		accountId: string;
		toAccountId: string;
		date: string;
		amount: string;
		categoryId: string;
		payee: string;
		note: string;
		tags: string;
		splits: { categoryId: string; amount: string }[];
	}

	interface Props {
		/** Id of the <form>, so the buttons at the bottom of the screen can submit it. */
		id: string;
		values: Values;
		accounts: { id: string; name: string }[];
		categories: Category[];
		errors?: Record<string, string>;
		/** New booking: starts with the calculator, offers "Wiederholen" and "Weiter". */
		quick?: boolean;
		action?: string;
		/** Current booking type (for the colour of the buttons outside the form). */
		type?: BookingType;
		/** Templates as chips below the split button (new booking only), most used first. */
		templates?: FormTemplate[];
		/** Behind the app lock: every booking goes into the offline queue (no data is loaded). */
		offlineOnly?: boolean;
	}

	interface FormTemplate {
		id: string;
		name: string;
		type: 'expense' | 'income';
		amountCents: number | null;
		categoryId: string | null;
		accountId: string | null;
		payee: string | null;
	}

	let {
		id: formId,
		values,
		accounts,
		categories,
		errors = {},
		quick = false,
		action = '?/save',
		type = $bindable(values.type),
		templates = [],
		offlineOnly = false
	}: Props = $props();

	const sheet = getSheetContext();

	// The form starts from the server values and is then edited locally.
	/* svelte-ignore state_referenced_locally */
	let expression = $state(values.amount);
	/* svelte-ignore state_referenced_locally */
	let categoryId = $state(values.categoryId);
	/* svelte-ignore state_referenced_locally */
	let accountId = $state(values.accountId);
	/* svelte-ignore state_referenced_locally */
	let toAccountId = $state(values.toAccountId);
	/* svelte-ignore state_referenced_locally */
	let date = $state(values.date);
	/* svelte-ignore state_referenced_locally */
	let payee = $state(values.payee);
	/* svelte-ignore state_referenced_locally */
	let note = $state(values.note);
	/* svelte-ignore state_referenced_locally */
	let tags = $state(
		values.tags
			.split(',')
			.map((tag) => tag.trim())
			.filter(Boolean)
	);
	let tagDraft = $state('');
	/* svelte-ignore state_referenced_locally */
	let splits = $state(values.splits.map((split) => ({ ...split })));
	/* svelte-ignore state_referenced_locally */
	let id = $state(values.id);
	/** All payees with count, last category and amount – loaded once, ranked while typing. */
	let payeeList = $state<PayeeStat[] | null>(null);
	let showSuggestions = $state(false);
	const suggestions = $derived(
		showSuggestions && payeeList && type !== 'transfer' ? rankPayees(payeeList, payee) : []
	);
	/** Template that filled the form (counted as used when the booking is saved). */
	let templateId = $state('');
	/** Last amount of the chosen payee when an amount had been typed already. */
	let lastAmountOffer = $state<number | null>(null);
	// Messages of the last save; cleared when "Weiter" starts the next booking.
	let shownErrors = $derived(errors);

	/** Which panel is docked at the bottom. A new booking starts with the calculator. */
	type Dock = 'amount' | 'category' | 'account' | 'toAccount' | null;
	/* svelte-ignore state_referenced_locally */
	let dock = $state<Dock>(
		quick && !values.amount && Object.keys(errors).length === 0 ? 'amount' : null
	);
	let dockHeight = $state(0);
	/** The next digit replaces the amount (after opening the calculator or "="). */
	let replaceAmount = $state(false);

	// A client-generated id makes saving idempotent: a double tap books only once.
	$effect(() => {
		if (!id) id = uuidv7();
	});

	const color = CONTROL_COLOR;
	const amountCents = $derived(evaluateAmount(expression));
	const calculating = $derived(hasOperator(expression));
	const visibleCategories = $derived(categories.filter((category) => category.kind === type));
	const category = $derived(categories.find((c) => c.id === categoryId));
	const accountName = (value: string) => accounts.find((a) => a.id === value)?.name;
	const categoryOptions = $derived(
		visibleCategories.map((c) => ({
			value: c.id,
			label: c.name,
			detail: c.path !== c.name ? c.path : undefined,
			icon: c.icon,
			color: c.color
		}))
	);
	const accountChoices = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));
	const splitMode = $derived(splits.length > 0);
	const splitRest = $derived.by(() => {
		if (amountCents === null) return null;
		const parts = splits.map((split) => parseCents(split.amount)).filter((v) => v !== null);
		return amountCents - sumCents(parts);
	});
	const tagsValue = $derived([...tags, tagDraft.trim()].filter(Boolean).join(', '));

	const TYPES = [
		{ value: 'income', label: commonTexts.income },
		{ value: 'expense', label: commonTexts.expense },
		{ value: 'transfer', label: commonTexts.transfer }
	] as const;

	function setType(next: BookingType) {
		type = next;
		if (!categories.some((c) => c.id === categoryId && c.kind === next)) categoryId = '';
		if (next === 'transfer') splits = [];
		else splits = splits.map((split) => ({ ...split, categoryId: '' }));
		if (dock === 'category' && next === 'transfer') dock = null;
	}

	function openDock(next: Dock) {
		dock = next;
		if (next === 'amount') replaceAmount = expression !== '';
	}

	/** Scrolls the edited row above the docked panel if the panel covers it. */
	function revealRow(id: string, behavior: ScrollBehavior) {
		const row = document.getElementById(id);
		const panel = document.querySelector('[data-dock-panel]');
		if (!row || !panel) return;
		const covered = row.getBoundingClientRect().bottom + 8 - panel.getBoundingClientRect().top;
		if (covered <= 0) return;
		const scroller = row.closest('.overflow-y-auto') ?? document.scrollingElement;
		scroller?.scrollBy({ top: covered, behavior });
	}

	let formShown = false;
	$effect(() => {
		// only once the panel has its height: the form needs that much room to scroll
		if (!dock || !dockHeight) return;
		const id = `${formId}-${dock}`;
		// while the form slides in, a second movement would only disturb
		const behavior = formShown ? 'smooth' : 'instant';
		void tick().then(() => revealRow(id, behavior));
		// once more when all animations are over
		const timer = setTimeout(() => {
			formShown = true;
			revealRow(id, 'smooth');
		}, 400);
		return () => clearTimeout(timer);
	});

	function finishAmount() {
		const value = evaluateAmount(expression);
		if (value !== null) expression = formatCents(value, { symbol: false });
		replaceAmount = true;
		return value;
	}

	/** The amount changed: an old "amount missing" message no longer applies. */
	function amountEdited() {
		replaceAmount = false;
		if (shownErrors.amount) shownErrors = { ...shownErrors, amount: '' };
	}

	/** "Return" on the keyboard closes it instead of sending the form. */
	function closeKeyboard(event: KeyboardEvent) {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		(event.currentTarget as HTMLInputElement).blur();
	}

	/** The second tap of a double tap on "Weiter": sends nothing and presses no key. */
	const DOUBLE_TAP_MS = 400;
	let nextAt = -DOUBLE_TAP_MS;
	const isDoubleTap = () => performance.now() - nextAt < DOUBLE_TAP_MS;

	function pressKey(key: string) {
		// the calculator slides in right under the finger
		if (isDoubleTap()) return;
		if (key !== 'ok' && key !== '=' && shownErrors.amount) amountEdited();
		if (/^\d$/.test(key) || key === decimalSign()) {
			if (replaceAmount) {
				expression = '';
				replaceAmount = false;
			}
			expression = typeOnPad(expression, key);
			return;
		}
		replaceAmount = false;
		if (key === 'back') expression = expression.slice(0, -1);
		else if (key === 'clear') expression = '';
		else if (key === '=') finishAmount();
		else if (key === 'ok') {
			const value = finishAmount();
			if (value === null || value <= 0) {
				// stay on the calculator until there is an amount
				shownErrors = { ...shownErrors, amount: formTexts.amount };
				return;
			}
			if (type !== 'transfer' && !splitMode && !categoryId) openDock('category');
			else dock = null;
		} else if (isOperator(key)) {
			if (expression === '') return;
			const last = expression.slice(-1);
			expression = (isOperator(last) ? expression.slice(0, -1) : expression) + key;
		}
	}

	function chooseCategory(value: string) {
		categoryId = categoryId === value ? '' : value;
		dock = null;
	}

	function chooseAccount(value: string) {
		if (dock === 'toAccount') toAccountId = value;
		else accountId = value;
		dock = null;
	}

	function startSplit() {
		splits = [
			{ categoryId, amount: '' },
			{ categoryId: '', amount: '' }
		];
		categoryId = '';
		dock = null;
	}

	function addTag() {
		const tag = tagDraft.trim().replace(/,$/, '').trim();
		if (tag && !tags.includes(tag)) tags = [...tags, tag];
		tagDraft = '';
	}

	/** "Wiederholen": a standing order with the same details, starting on this date. */
	async function repeat() {
		// a plain value, not reactive state
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams({ art: type, datum: date });
		if (amountCents !== null && amountCents > 0) params.set('betrag', String(amountCents));
		if (accountId) params.set('konto', accountId);
		if (type === 'transfer' && toAccountId) params.set('zielkonto', toAccountId);
		if (type !== 'transfer' && categoryId) params.set('kategorie', categoryId);
		const name = payee.trim() || category?.name || '';
		if (name) params.set('name', name);
		if (payee.trim()) params.set('empfaenger', payee.trim());
		const href = `/dauerauftraege/neu?${params}`;
		if (sheet) {
			await sheet.close();
			await openSheet(href);
		} else {
			await goto(href);
		}
	}

	let payeesRequested = false;
	async function loadPayees() {
		if (payeesRequested || offlineOnly) return;
		payeesRequested = true;
		try {
			const response = await fetch('/api/payees');
			if (response.ok) payeeList = await response.json();
		} catch {
			// Suggestions are a convenience; typing works without them.
			payeesRequested = false;
		}
	}

	function applySuggestion(suggestion: PayeeStat) {
		payee = suggestion.payee;
		showSuggestions = false;
		lastAmountOffer = null;
		if (type === 'transfer') return;
		if (suggestion.type !== type) setType(suggestion.type);
		if (!splitMode && suggestion.categoryId) categoryId = suggestion.categoryId;
		const last = formatCents(suggestion.lastAmountCents as Cents, { symbol: false });
		if (!expression.trim()) expression = last;
		else if (amountCents !== suggestion.lastAmountCents)
			lastAmountOffer = suggestion.lastAmountCents;
	}

	/** Fills the form from a template – nothing is saved until "Speichern". */
	function applyTemplate(template: FormTemplate) {
		templateId = template.id;
		setType(template.type);
		if (template.amountCents !== null)
			expression = formatCents(template.amountCents as Cents, { symbol: false });
		if (!splitMode && template.categoryId) categoryId = template.categoryId;
		if (template.accountId) accountId = template.accountId;
		payee = template.payee ?? template.name;
		showSuggestions = false;
		lastAmountOffer = null;
		if (template.amountCents === null) openDock('amount');
		else dock = null;
	}

	function takeLastAmount() {
		if (lastAmountOffer === null) return;
		expression = formatCents(lastAmountOffer as Cents, { symbol: false });
		lastAmountOffer = null;
	}

	/** Everything that can be typed, to bring it back after a failed "Weiter" or the app lock. */
	const typed = () => ({
		id,
		type,
		date,
		expression,
		accountId,
		toAccountId,
		categoryId,
		payee,
		note,
		tags: [...tags],
		tagDraft,
		splits: splits.map((split) => ({ ...split })),
		templateId
	});
	type Typed = ReturnType<typeof typed>;

	function bringBack(values: Typed) {
		({
			id,
			type,
			date,
			expression,
			accountId,
			toAccountId,
			categoryId,
			payee,
			note,
			tags,
			tagDraft,
			splits,
			templateId
		} = values);
		showSuggestions = false;
		lastAmountOffer = null;
		dock = null;
	}

	const untouched = () =>
		!expression && !payee && !note && !tags.length && !tagDraft && !splits.length;

	/** On a Mac the cursor belongs in the amount; on a phone the calculator is already open. */
	async function focusAmount() {
		if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
		await tick();
		document.getElementById(`${formId}-amount`)?.focus({ preventScroll: true });
	}

	onMount(() => {
		const draft = offlineOnly ? null : takeDraft<Typed>();
		if (draft) bringBack(draft);
		// after the sheet has taken the focus
		else if (dock === 'amount') setTimeout(focusAmount);
		const beforeLock = () => {
			if (!offlineOnly && !(quick && untouched())) keepDraft(typed());
		};
		window.addEventListener(BEFORE_LOCK_EVENT, beforeLock);
		return () => window.removeEventListener(BEFORE_LOCK_EVENT, beforeLock);
	});

	/** After "Weiter": ready for the next booking with the same type, account and date. */
	function startNext() {
		id = uuidv7();
		expression = '';
		payee = '';
		note = '';
		tags = [];
		tagDraft = '';
		categoryId = '';
		splits = [];
		showSuggestions = false;
		lastAmountOffer = null;
		templateId = '';
		shownErrors = {};
		openDock('amount');
		void focusAmount();
	}

	let offlineMessage = $state<{ ok: boolean; text: string } | null>(null);

	/** The booking in the submitted form as entry of the offline queue, or why it cannot wait. */
	function offlineEntry(formData: FormData): OutboxEntry | string {
		const text = (name: string) => String(formData.get(name) ?? '').trim();
		const cents = parseCents(text('amount'));
		if (cents === null || cents <= 0) return formTexts.amount;
		if (cents > MAX_AMOUNT_CENTS) return formTexts.amountTooLarge;
		if (!isPlausibleDate(text('date'))) return implausibleDate();
		if (formData.has('splitAmount')) return t.splitNeedsConnection;
		const kind = text('type') as BookingType;
		const transfer = kind === 'transfer';
		if (transfer && (!text('toAccountId') || text('toAccountId') === text('accountId')))
			return t.otherTarget;
		return {
			id: text('id') || uuidv7(),
			type: kind,
			accountId: text('accountId'),
			toAccountId: transfer ? text('toAccountId') : null,
			date: text('date'),
			amountCents: cents,
			categoryId: transfer ? null : text('categoryId') || null,
			payee: text('payee') || null,
			note: text('note') || null,
			tags: text('tags')
				.split(',')
				.map((tag) => tag.trim())
				.filter(Boolean),
			label:
				text('payee') ||
				categories.find((c) => c.id === text('categoryId'))?.name ||
				(transfer ? commonTexts.transfer : navigationTexts.booking),
			queuedAt: new Date().toISOString()
		};
	}

	function sayOffline(ok: boolean, text: string, short = text) {
		offlineMessage = { ok, text };
		toast(short, { kind: ok ? 'info' : 'error' });
	}

	/** Puts the booking into the offline queue. False (with a message) when that is not possible. */
	async function queue(entry: OutboxEntry | string): Promise<boolean> {
		if (typeof entry === 'string') {
			sayOffline(false, entry);
			return false;
		}
		try {
			await enqueue(entry);
			return true;
		} catch {
			sayOffline(false, t.notStored);
			return false;
		}
	}

	async function saveOffline(formData: FormData, keepOpen: boolean) {
		if (!(await queue(offlineEntry(formData)))) return;
		startNext();
		sayOffline(true, t.storedOffline, t.savedOffline);
		if (sheet && !keepOpen) void sheet.close();
	}

	const UNREACHABLE = t.storedUnreachable;

	/** The device is online, but the server does not answer (restart, VPN off). */
	async function saveUnreachable(formData: FormData): Promise<boolean> {
		if (!(await queue(offlineEntry(formData)))) return false;
		startNext();
		sayOffline(true, UNREACHABLE);
		await sheet?.close();
		return true;
	}

	const offline = () => offlineOnly || (typeof navigator !== 'undefined' && !navigator.onLine);

	/**
	 * Without VPN a request hangs for a minute instead of failing. A new booking does not wait
	 * that long – should it have arrived after all, its id keeps it from being booked twice.
	 */
	const PATIENCE_MS = 12_000;
	function giveUpLater(controller: AbortController): () => void {
		const timer = setTimeout(
			() => controller.abort(new DOMException('no answer', 'TimeoutError')),
			PATIENCE_MS
		);
		return () => clearTimeout(timer);
	}

	let answered = () => {};
	/* svelte-ignore state_referenced_locally */
	const standard = formSubmit({
		before: ({ formData, controller }) => {
			offlineMessage = null;
			dock = null;
			if (!quick) return;
			// Without a connection a new booking goes into the offline queue instead.
			if (offline()) {
				void saveOffline(formData, false);
				return false;
			}
			answered = giveUpLater(controller);
		},
		unreachable: quick ? saveUnreachable : undefined
	});

	/** Nothing the server would object to – so "Weiter" need not wait for its answer. */
	const looksComplete = () =>
		amountCents !== null &&
		amountCents > 0 &&
		amountCents <= MAX_AMOUNT_CENTS &&
		isPlausibleDate(date) &&
		(type !== 'transfer' || (toAccountId !== '' && toAccountId !== accountId)) &&
		(!splitMode || splitRest === 0);

	// The list behind the form is only loaded again when the form is gone: SvelteKit opens the
	// whole page anew when the server cannot be reached for that, and what is typed would be lost.
	let listOutdated = false;
	onDestroy(() => {
		if (listOutdated && sheet) void refreshAll();
	});

	/** "Weiter" saves and keeps the form open for the next booking. */
	const submit: SubmitFunction = (input) => {
		if (input.submitter?.getAttribute('name') !== 'next') {
			const handle = standard(input);
			return typeof handle === 'function'
				? (outcome) => {
						answered();
						return handle(outcome);
					}
				: handle;
		}
		if (untouched() && isDoubleTap()) {
			input.cancel();
			return;
		}
		offlineMessage = null;
		if (offline()) {
			input.cancel();
			void saveOffline(input.formData, true);
			return;
		}
		// The form is free for the next booking at once. If this one fails, it comes back – or
		// waits in the offline queue when something new has been typed in the meantime.
		const sent = typed();
		const ahead = looksComplete();
		if (ahead) {
			startNext();
			nextAt = performance.now();
		}
		const received = giveUpLater(input.controller);
		return async ({ result, formData }) => {
			received();
			if (result.type === 'redirect') {
				if (!ahead) startNext();
				toast(t.savedNextOne);
				listOutdated = true;
				return;
			}
			const free = ahead && untouched();
			if (result.type === 'error') {
				if (isUnreachable(result) && (await queue(offlineEntry(formData)))) {
					if (!ahead) startNext();
					sayOffline(true, UNREACHABLE);
					return;
				}
				if (free) bringBack(sent);
				if (!isUnreachable(result)) toastError(result);
				return;
			}
			const failed = ((result.type === 'failure' && result.data?.errors) || {}) as Record<
				string,
				string
			>;
			const reason = Object.values(failed)[0] ?? t.refused;
			if (ahead && !free) {
				const entry = offlineEntry(formData);
				if (await queue(typeof entry === 'string' ? entry : { ...entry, error: reason }))
					toast(t.lastNotSaved(reason), { kind: 'error' });
				return;
			}
			if (free) bringBack(sent);
			await applyAction(result);
			toast(failed._form ?? feedbackTexts.notSaved, { kind: 'error' });
		};
	};
</script>

<form
	id={formId}
	method="POST"
	{action}
	class="space-y-5"
	style:--type={color}
	use:enhance={submit}
>
	<input type="hidden" name="id" value={id} />
	<input type="hidden" name="type" value={type} />

	<Segmented
		options={TYPES}
		value={type}
		label={commonTexts.kind}
		color={CONTROL_FILL}
		onchange={setType}
	/>

	<div class="rounded-xl bg-surface px-4 [&>*:last-child>div]:shadow-none">
		<FieldRow label={commonTexts.date} for={`${formId}-date`} error={shownErrors.date}>
			<span class="relative flex min-h-row min-w-0 flex-1 items-center">
				<span class="text-body whitespace-nowrap" aria-hidden="true"
					>{date ? formatDateWeekday(date, { shortYear: quick }) : '–'}</span
				>
				<input
					id={`${formId}-date`}
					name="date"
					type="date"
					required
					bind:value={date}
					class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					onclick={(event) => {
						try {
							event.currentTarget.showPicker?.();
						} catch {
							// not supported – the browser opens its own picker
						}
					}}
				/>
			</span>
			{#snippet aside()}
				{#if quick}
					<button
						type="button"
						class="press relative -mr-2 flex min-h-tap shrink-0 items-center gap-1 rounded-full px-2 text-footnote font-semibold text-(--type)"
						onclick={repeat}
					>
						<Icon name="repeat" size={16} />
						{t.repeat}
					</button>
				{/if}
			{/snippet}
		</FieldRow>

		<FieldRow
			label={commonTexts.amount}
			for={`${formId}-amount`}
			active={dock === 'amount'}
			error={shownErrors.amount}
		>
			<span class="flex min-w-0 flex-1 items-center gap-1.5">
				<span class="amount text-title3 text-(--type)" aria-hidden="true">€</span>
				<input
					id={`${formId}-amount`}
					inputmode="none"
					autocomplete="off"
					enterkeyhint="done"
					placeholder={formTexts.zero}
					class="field-control amount min-h-row min-w-0 flex-1 text-title3 font-semibold text-(--type)"
					bind:value={expression}
					onfocus={() => {
						if (dock !== 'amount') openDock('amount');
						else revealRow(`${formId}-amount`, 'smooth');
					}}
					oninput={amountEdited}
					onkeydown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault();
							pressKey('ok');
						}
					}}
				/>
				{#if calculating}
					<span class="amount shrink-0 text-subhead text-muted" data-testid="amount-result">
						= {amountCents === null ? '?' : formatCents(amountCents)}
					</span>
				{/if}
			</span>
			<input
				type="hidden"
				name="amount"
				value={amountCents === null ? expression : formatCents(amountCents, { symbol: false })}
			/>
		</FieldRow>

		{#if type === 'transfer'}
			{#each [{ key: 'account', label: commonTexts.fromAccount, value: accountId, error: shownErrors.accountId }, { key: 'toAccount', label: commonTexts.toAccount, value: toAccountId, error: shownErrors.toAccountId }] as row (row.key)}
				<FieldRow
					label={row.label}
					for={`${formId}-${row.key}`}
					active={dock === row.key}
					error={row.error}
				>
					<button
						type="button"
						id={`${formId}-${row.key}`}
						class="press relative flex min-h-row min-w-0 flex-1 items-center rounded-lg text-left text-body press-wide"
						onclick={() => openDock(row.key as Dock)}
					>
						<span class={['truncate', !row.value && 'text-muted']}
							>{accountName(row.value) ?? commonTexts.chooseAccount}</span
						>
					</button>
				</FieldRow>
			{/each}
			<input type="hidden" name="accountId" value={accountId} />
			<input type="hidden" name="toAccountId" value={toAccountId} />
		{:else}
			{#if !splitMode}
				<FieldRow
					label={commonTexts.category}
					for={`${formId}-category`}
					active={dock === 'category'}
					error={shownErrors.categoryId}
				>
					<button
						type="button"
						id={`${formId}-category`}
						class="press relative flex min-h-row min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left text-body press-wide"
						data-testid="category-value"
						onclick={() => openDock('category')}
					>
						{#if category}
							<IconBadge icon={category.icon} color={category.color} />
							<span class="truncate">{category.name}</span>
						{:else}
							<span class="text-muted">{t.chooseCategory}</span>
						{/if}
					</button>
				</FieldRow>
				<input type="hidden" name="categoryId" value={categoryId} />
			{/if}
			<FieldRow
				label={commonTexts.account}
				for={`${formId}-account`}
				active={dock === 'account'}
				error={shownErrors.accountId}
			>
				<button
					type="button"
					id={`${formId}-account`}
					class="press relative flex min-h-row min-w-0 flex-1 items-center rounded-lg text-left text-body press-wide"
					onclick={() => openDock('account')}
				>
					<span class={['truncate', !accountId && 'text-muted']}
						>{accountName(accountId) ?? commonTexts.chooseAccount}</span
					>
				</button>
			</FieldRow>
			<input type="hidden" name="accountId" value={accountId} />
		{/if}

		<FieldRow
			label={type === 'income' ? t.payer : type === 'transfer' ? t.title : t.payee}
			for={`${formId}-payee`}
			error={shownErrors.payee}
		>
			<input
				id={`${formId}-payee`}
				name="payee"
				maxlength={120}
				autocomplete="off"
				placeholder="optional"
				class="field-control min-h-row text-body"
				enterkeyhint="done"
				bind:value={payee}
				oninput={() => {
					showSuggestions = true;
					lastAmountOffer = null;
				}}
				onkeydown={closeKeyboard}
				onfocus={() => {
					dock = null;
					void loadPayees();
				}}
			/>
		</FieldRow>

		{#if suggestions.length > 0}
			<!-- Suggestions right below the field: name, category and last amount. -->
			<ul class="-mx-4 bg-surface-2/40 hairline-b" data-testid="payee-suggestions">
				{#each suggestions as suggestion (suggestion.payee)}
					<li>
						<button
							type="button"
							class="flex min-h-row w-full items-center gap-3 row-press px-4 py-2 text-left"
							onclick={() => applySuggestion(suggestion)}
						>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-body">{suggestion.payee}</span>
								<span class="block truncate text-footnote text-muted"
									>{categories.find((c) => c.id === suggestion.categoryId)?.name ??
										commonTexts.noCategory}</span
								>
							</span>
							<span class="amount shrink-0 text-subhead text-muted"
								>{formatCents(suggestion.lastAmountCents as Cents)}</span
							>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if lastAmountOffer !== null}
			<div class="py-2">
				<button
					type="button"
					class="press relative flex min-h-tap items-center gap-1.5 rounded-full border border-(--type) px-4 text-subhead font-semibold text-(--type)"
					data-testid="last-amount"
					onclick={takeLastAmount}
				>
					<Icon name="undo" size={16} />
					{t.takeLastAmount(formatCents(lastAmountOffer as Cents))}
				</button>
			</div>
		{/if}

		<FieldRow label={commonTexts.note} for={`${formId}-note`} error={shownErrors.note}>
			<input
				id={`${formId}-note`}
				name="note"
				maxlength={500}
				placeholder="optional"
				class="field-control min-h-row text-body"
				enterkeyhint="done"
				bind:value={note}
				onkeydown={closeKeyboard}
				onfocus={() => (dock = null)}
			/>
		</FieldRow>

		<FieldRow label={t.tags} for={`${formId}-tags`}>
			<span class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-2">
				{#each tags as tag (tag)}
					<span
						class="flex min-h-8 max-w-full items-center gap-0.5 rounded-full border border-(--type) pl-3 text-subhead text-(--type)"
					>
						<span class="min-w-0 truncate">{tag}</span>
						<button
							type="button"
							class="press relative -my-1.5 flex size-tap shrink-0 items-center justify-center rounded-full"
							aria-label={t.removeTag(tag)}
							onclick={() => (tags = tags.filter((entry) => entry !== tag))}
						>
							<Icon name="x" size={14} />
						</button>
					</span>
				{/each}
				<input
					id={`${formId}-tags`}
					enterkeyhint="done"
					placeholder={t.addTag}
					maxlength={40}
					autocomplete="off"
					class="field-control min-h-tap w-24 min-w-24 flex-1 text-body"
					bind:value={tagDraft}
					onfocus={() => (dock = null)}
					onkeydown={(event) => {
						if (event.key === 'Enter' || event.key === ',') {
							event.preventDefault();
							addTag();
						}
					}}
				/>
			</span>
			<input type="hidden" name="tags" value={tagsValue} />
		</FieldRow>
	</div>

	{#if splitMode}
		<div class="space-y-4">
			{#each splits as split, index (index)}
				<List header={t.part(index + 1)}>
					{#snippet aside()}
						<button
							type="button"
							class="press relative -my-3 min-h-tap rounded-full px-2 text-subhead text-negative"
							aria-label={t.removePart(index + 1)}
							onclick={() => (splits = splits.filter((_, i) => i !== index))}
						>
							{commonTexts.remove}
						</button>
					{/snippet}
					<Picker
						label={commonTexts.category}
						name="splitCategory"
						options={categoryOptions}
						bind:value={split.categoryId}
						testid={`split-category-${index + 1}`}
					/>
					<TextField
						label={commonTexts.amount}
						name="splitAmount"
						amount
						suffix="€"
						placeholder={formTexts.zero}
						aria-label={t.amountOfPart(index + 1)}
						bind:value={split.amount}
					/>
				</List>
			{/each}
			<div class="flex items-center justify-between gap-3 px-1">
				<Button
					variant="tinted"
					size="regular"
					icon="plus"
					onclick={() => (splits = [...splits, { categoryId: '', amount: '' }])}
				>
					{t.addPart}
				</Button>
				{#if splitRest !== null}
					<p class={['amount text-subhead', splitRest === 0 ? 'text-positive' : 'text-warning']}>
						{splitRest === 0 ? t.allAssigned : t.leftToAssign(formatCents(splitRest as Cents))}
					</p>
				{/if}
			</div>
			{#if shownErrors.splits}
				<p class="px-1 text-footnote text-negative" role="alert">{shownErrors.splits}</p>
			{/if}
		</div>
	{:else if type !== 'transfer'}
		<button
			type="button"
			class="press relative flex min-h-tap items-center gap-2 rounded-full px-1 text-subhead text-(--type)"
			onclick={startSplit}
		>
			<Icon name="copy" size={18} />
			{t.splitOver}
		</button>
	{/if}

	{#if quick && templates.length > 0}
		<!-- Templates: a tap fills the form; saving still needs "Speichern". -->
		<section aria-label={navigationTexts.templates}>
			<h2 class="px-1 pb-1.5 text-subhead font-semibold text-muted">{navigationTexts.templates}</h2>
			<div class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" data-testid="template-chips">
				{#each templates as template (template.id)}
					<button
						type="button"
						aria-pressed={templateId === template.id}
						class={[
							'press relative flex min-h-tap shrink-0 items-center gap-2 rounded-full px-4 text-subhead',
							templateId === template.id
								? 'text-accent-fg'
								: 'bg-surface text-fg shadow-[inset_0_0_0_0.5px_var(--separator)]'
						]}
						style:background-color={templateId === template.id ? CONTROL_FILL : undefined}
						onclick={() => applyTemplate(template)}
					>
						<Icon name="star" size={16} class={templateId === template.id ? '' : 'text-warning'} />
						<span class="max-w-40 truncate">{template.name}</span>
						{#if template.amountCents !== null}
							<span class={['amount', templateId !== template.id && 'text-muted']}
								>{formatCents(template.amountCents as Cents)}</span
							>
						{/if}
					</button>
				{/each}
			</div>
		</section>
	{/if}
	<input type="hidden" name="templateId" value={templateId} />

	{#if shownErrors._form}
		<p class="px-1 text-footnote text-negative" role="alert">{shownErrors._form}</p>
	{/if}
	{#if offlineMessage && !sheet}
		<p
			class={['px-1 text-subhead', offlineMessage.ok ? 'text-positive' : 'text-negative']}
			role={offlineMessage.ok ? 'status' : 'alert'}
			data-testid="offline-message"
		>
			{offlineMessage.text}
		</p>
	{/if}

	<!-- room for the docked panel, so every row can be scrolled above it -->
	{#if dock}<div aria-hidden="true" style:height={`${dockHeight}px`}></div>{/if}
</form>

{#if dock === 'amount'}
	<DockPanel
		title={commonTexts.amount}
		{color}
		bind:height={dockHeight}
		onclose={() => (dock = null)}
	>
		<CalcPad onkey={pressKey} />
	</DockPanel>
{:else if dock === 'category'}
	<DockPanel
		title={commonTexts.category}
		{color}
		bind:height={dockHeight}
		onclose={() => (dock = null)}
		testid="category-panel"
	>
		<ChoiceGrid
			label={t.selection}
			choices={visibleCategories.map((c) => ({
				value: c.id,
				label: c.name,
				icon: c.icon,
				color: c.color
			}))}
			value={categoryId}
			onchoose={chooseCategory}
			testid="category-tiles"
		/>
	</DockPanel>
{:else if dock === 'account' || dock === 'toAccount'}
	<DockPanel
		title={dock === 'toAccount'
			? commonTexts.toAccount
			: type === 'transfer'
				? commonTexts.fromAccount
				: commonTexts.account}
		{color}
		bind:height={dockHeight}
		onclose={() => (dock = null)}
		testid="account-panel"
	>
		<ChoiceGrid
			label={t.selection}
			choices={accountChoices}
			value={dock === 'toAccount' ? toAccountId : accountId}
			onchoose={chooseAccount}
			testid="account-tiles"
		/>
	</DockPanel>
{/if}
