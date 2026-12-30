import { t } from '#lib/i18n/forms/index.ts';
import { isUnclearNumber } from '#lib/money/index.ts';

/** Why a typed quantity or price was not understood; `otherwise` when nothing special is wrong. */
export function numberError(input: string, otherwise: string): string {
	if (!isUnclearNumber(input)) return otherwise;
	const typed = input.trim();
	return t.unclear(typed.replace(',', ''), typed.replace(',', '.'));
}
