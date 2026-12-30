import { text } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** Used by the Docker health check. */
export const GET: RequestHandler = () => text('ok');
