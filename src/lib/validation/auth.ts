import { z } from 'zod';
import { PASSWORD_MIN_LENGTH } from './limits.ts';
import { t } from '#lib/i18n/auth/index.ts';

const password = z
	.string()
	.min(PASSWORD_MIN_LENGTH, { error: () => t.passwordTooShort(PASSWORD_MIN_LENGTH) })
	.max(200, { error: () => t.passwordTooLong(200) });

export const setupSchema = z
	.object({ password, passwordConfirm: z.string() })
	.refine((data) => data.password === data.passwordConfirm, {
		path: ['passwordConfirm'],
		error: () => t.passwordsDiffer
	});

export const loginSchema = z.object({
	password: z
		.string()
		.min(1, { error: () => t.passwordNeeded })
		.max(200)
});
