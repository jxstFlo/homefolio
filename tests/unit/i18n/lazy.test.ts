import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, test, vi } from 'vitest';
import { sourceFiles } from '../../i18n/scan.ts';

/**
 * Everything that runs once, while a file loads, keeps the language of that moment. So a text or a
 * formatted amount may only be used inside a function or a getter – `z.date({ error: () => t.date })`,
 * not `z.date(t.date)`.
 */
function usedWhileLoading(file: string, code: string): string[] {
	const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
	const names = new Set<string>();
	for (const statement of source.statements) {
		if (!ts.isImportDeclaration(statement)) continue;
		const from = (statement.moduleSpecifier as ts.StringLiteral).text;
		const bindings = statement.importClause?.namedBindings;
		if (!bindings || !ts.isNamedImports(bindings)) continue;
		for (const element of bindings.elements) {
			const name = (element.propertyName ?? element.name).text;
			const text = name === 't' && from.includes('/i18n/');
			if (text || /^format[A-Z]/.test(name)) names.add(element.name.text);
		}
	}

	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isFunctionLike(node) || ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
		if (ts.isIdentifier(node) && names.has(node.text)) {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart());
			found.push(`${file}:${line + 1} ${node.parent.getText()}`);
		}
		ts.forEachChild(node, visit);
	};
	source.statements.forEach(visit);
	return found;
}

test('finds a text that is copied while the file loads', () => {
	const code = [
		"import { t as texts } from '#lib/i18n/common/index.ts';",
		'const a = min(1, texts.save);',
		'const b = min(1, { error: () => texts.save });',
		'const c = { get label() { return texts.save; } };'
	].join('\n');
	expect(usedWhileLoading('x.ts', code)).toEqual(['x.ts:2 texts.save']);
});

test('no file keeps a text in the language it was loaded in', () => {
	const files = sourceFiles().filter((file) => file.endsWith('.ts'));
	expect(files.length).toBeGreaterThan(100);
	expect(files.flatMap((file) => usedWhileLoading(file, readFileSync(file, 'utf8')))).toEqual([]);
});

/**
 * The same, but for real: loads every file and notes who asks for the language meanwhile. So it also
 * sees a text that comes from the label of another file.
 */
test('no file asks for the language while it is loaded', { timeout: 60_000 }, async () => {
	const asked = new Set<string>();
	vi.resetModules();
	vi.doMock('../../../src/lib/i18n/language.ts', async (original) => ({
		...(await original<typeof import('../../../src/lib/i18n/language.ts')>()),
		language: () => {
			const place = new Error().stack
				?.split('\n')
				.find((line) => /\/src\/(?!lib\/i18n\/)/.test(line));
			asked.add(place?.trim() ?? 'unknown place');
			return 'en';
		}
	}));
	const files = import.meta.glob([
		'../../../src/**/*.ts',
		// only runs in the browser, in a scope of its own
		'!../../../src/service-worker.ts'
	]);
	expect(Object.keys(files).length).toBeGreaterThan(100);
	for (const load of Object.values(files)) await load();
	expect([...asked]).toEqual([]);
});
