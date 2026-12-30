/**
 * Creates demo data for development: `npm run seed` (in English) or `npm run seed -- de` (in German)
 * All data is invented. Never run this against your real database.
 */
import { openDatabase } from '../src/lib/db/client.ts';
import { runMigrations } from '../src/lib/db/migrate.ts';
import { createUser } from '../src/lib/server/auth/users.ts';
import { hasUser } from '../src/lib/server/auth/users.ts';
import { readEnv } from '../src/lib/server/env.ts';
import { toIsoDate } from '../src/lib/dates.ts';
import { createDemoData } from './demo-data.ts';

export const DEMO_PASSWORD = 'demo-password';

if (process.env.NODE_ENV === 'production') {
	console.error('The seed script is for development only.');
	process.exit(1);
}

const env = readEnv();
const db = openDatabase(env.databaseFile);
runMigrations(db, { migrationsDir: env.migrationsDir, backupDir: env.backupDir });

if (hasUser(db)) {
	console.log('Database already contains a user – nothing to do.');
} else {
	await createUser(db, DEMO_PASSWORD);
	createDemoData(db, toIsoDate(), process.argv[2] === 'de' ? 'de' : 'en');
	console.log(`Demo user and invented household created. Password: ${DEMO_PASSWORD}`);
}
db.$client.close();
