/**
 * Booking types. Controls (type switch, amount, OK, Speichern …) are always in the app's accent
 * colour; whether money comes in or goes out is shown only by the sign and colour of amounts in
 * lists.
 */
export type BookingType = 'expense' | 'income' | 'transfer';

/** Text and lines of the controls in booking forms – the same for every type. */
export const CONTROL_COLOR = 'var(--accent)';

/** Filled controls (selected segment, "Speichern"); the text on it is `accent-fg`. */
export const CONTROL_FILL = 'var(--accent-fill)';
