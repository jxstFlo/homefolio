// Forgot the password? This removes the login (and all active sessions), nothing else.
// Afterwards the app shows the "set a password" page again. All financial data is kept.
//
//   docker compose exec app node reset-password.mjs
import path from 'node:path';
import Database from 'better-sqlite3';

const file = path.join(path.resolve(process.env.DATA_DIR ?? './data'), 'finanzen.db');
const db = new Database(file, { fileMustExist: true });
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.transaction(() => {
	db.prepare('DELETE FROM sessions').run();
	db.prepare('DELETE FROM users').run();
})();
db.close();
console.log('Password removed. Open the app in the browser and set a new password.');
console.log(
	'Do this right away: until then, every device that can open the app can set the new password.'
);
