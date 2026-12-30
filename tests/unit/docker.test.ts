import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const compose = fs.readFileSync('docker-compose.yml', 'utf8');

describe('docker-compose.yml', () => {
	it('only reads variables that are documented in .env.example', () => {
		const example = fs.readFileSync('.env.example', 'utf8');
		const used = new Set([...compose.matchAll(/\$\{([A-Z_]+)/g)].map((match) => match[1]));
		expect([...used].sort()).toEqual(['HOMEFOLIO_PORT', 'ORIGIN']);
		for (const name of used) expect(example).toMatch(new RegExp(`^${name}=`, 'm'));
	});

	// The data of existing installations hangs on these names: with other ones the app would start empty.
	it('keeps the project name and the volumes', () => {
		expect(compose).toMatch(/^name: homefolio$/m);
		expect(compose).toMatch(/^\s+- data:\/data$/m);
		expect(compose).toMatch(/^\s+- backups:\/backups$/m);
		expect(compose).toMatch(/^volumes:\n {2}data:\n {2}backups:\s*$/m);
	});

	it('is only reachable from the machine itself', () => {
		expect(compose).toMatch(/^\s+- '127\.0\.0\.1:\$\{HOMEFOLIO_PORT:-3000\}:3000'$/m);
	});
});
