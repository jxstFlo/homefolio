/**
 * Finds texts for people that are written directly into the code instead of the language files.
 * Used by tests/unit/i18n/hardcoded.test.ts. It reads the syntax tree, so comments, imports and
 * types never count. It may miss a very short text ("ab"), but it does not cry wolf.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

export interface Finding {
	line: number;
	text: string;
}

const GERMAN_LETTERS = /[äöüÄÖÜß„‚]/;
/** Words that neither an English text nor code has (so not „am“ and „an“), for texts that start with a small letter. */
const GERMAN_WORDS =
	/(^|[\s(])(ab|abgelehnt|alle|als|anzeigen|auf|aus|ausgegeben|bearbeiten|beendet|bei|bekommen|bis|daneben|dann|das|dein|deine|dem|den|der|des|dies|diese|diesem|diesen|dieser|dieses|ein|eine|einen|eingegangen|eingerichtet|eintragen|erstellt|fehlt|genau|gespeichert|gibt|gilt|hat|heute|im|inkl|insgesamt|ist|je|jetzt|kein|keine|keiner|mit|nach|nicht|noch|nur|oder|ohne|pro|realisiert|schon|seit|sind|statt|steuerfrei|und|unter|verbraucht|verschieben|vom|von|vor|wie|wird|zu|zuletzt|zum|zur|Jahr|Monat|Stück|Tag|Tage|Uhr)($|[\s.,:;!?)])/;
/** "Konto", "Bitte wählen" – but not "Content-Type", "ArrowDown" or "Europe/Berlin". */
const CAPITALISED = /^[A-ZÄÖÜ][a-zäöüß]+($|[\s.,:;!?…)–-])/;
/** Names that stay the same in every language, and words the browser or a protocol needs. */
const NO_TEXT = new Set([
	...['Homefolio', 'Android', 'Mac', 'Windows', 'Linux', 'Edge', 'Firefox', 'Chrome', 'Safari'],
	...['Backspace', 'Delete', 'End', 'Enter', 'Escape', 'Home', 'Space', 'Tab'],
	...['Accept', 'Authorization', 'Bearer', 'Origin', 'Urgency'],
	'Cents', // the TypeScript type
	'Max', // key of a period
	'aus' // value of the setting "lock_after"
]);

/** German for sure: letters that English does not have, or typical short words. */
export const looksGerman = (text: string): boolean =>
	GERMAN_LETTERS.test(text) || GERMAN_WORDS.test(text) || /z\. ?B\./.test(text);

/** "0,00" as an example in a field: on an English page it would invite the wrong decimal sign. */
const GERMAN_NUMBER = /^\d[\d.]*,\d+$/;

export function looksLikeText(text: string): boolean {
	if (['von', 'bis', 'frei', 'nach'].includes(text)) return false; // names in the address of a page
	if (GERMAN_NUMBER.test(text)) return true;
	// "· Homefolio" is still only the name
	const words = text.replace(/^[^\p{L}<]+|[^\p{L}]+$/gu, '');
	if (words.length < 2 || NO_TEXT.has(words)) return false;
	if (/^[A-Z][a-z]+(-[A-Z][a-z]+)+$/.test(words)) return false; // HTTP header
	// the day in „eingerichtet am …“
	return looksGerman(text) || CAPITALISED.test(words) || /^ ?am $/.test(text);
}

/** Texts for the log or for programming errors stay English and are not shown in the app. */
function isForDevelopers(node: ts.Node): boolean {
	for (let parent = node.parent; parent; parent = parent.parent) {
		if (ts.isNewExpression(parent)) {
			// a German one was written for the user: such messages are shown or stored somewhere
			return (
				/^(Error|RangeError|TypeError|SyntaxError)$/.test(parent.expression.getText()) &&
				!looksGerman((node as ts.LiteralLikeNode).text)
			);
		}
		if (ts.isCallExpression(parent)) return /^console\./.test(parent.expression.getText());
		if (ts.isStatement(parent) || ts.isFunctionLike(parent)) return false;
	}
	return false;
}

export function scanTypeScript(source: string, file = 'file.ts'): Finding[] {
	const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
	const findings: Finding[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
		if (
			(ts.isStringLiteral(node) ||
				ts.isNoSubstitutionTemplateLiteral(node) ||
				ts.isTemplateHead(node) ||
				ts.isTemplateMiddle(node) ||
				ts.isTemplateTail(node)) &&
			looksLikeText(node.text) &&
			!isForDevelopers(node)
		) {
			findings.push({
				line: root.getLineAndCharacterOfPosition(node.getStart()).line + 1,
				text: node.text.trim()
			});
		}
		ts.forEachChild(node, visit);
	};
	visit(root);
	return findings;
}

interface SvelteNode {
	type?: string;
	start?: number;
	end?: number;
	data?: string;
	[key: string]: unknown;
}

export function scanSvelte(source: string): Finding[] {
	const root = parse(source, { modern: true });
	const findings: Finding[] = [];
	const lineAt = (offset: number) => source.slice(0, offset).split('\n').length;
	const addCode = (node: SvelteNode) => {
		const offset = lineAt(node.start!) - 1;
		for (const { line, text } of scanTypeScript(`(${source.slice(node.start, node.end)})`))
			findings.push({ line: line + offset, text });
	};
	const visit = (node: unknown, inAttribute: boolean): void => {
		if (Array.isArray(node)) return node.forEach((child) => visit(child, inAttribute));
		if (typeof node !== 'object' || node === null) return;
		const { type, data, start } = node as SvelteNode;
		if (type === 'Text') {
			const text = String(data).trim();
			if (inAttribute ? looksLikeText(text) : /\p{L}{2}/u.test(text))
				findings.push({
					line: lineAt(start! + String(data).search(/\S/)),
					text: text.replace(/\s+/g, ' ')
				});
			return;
		}
		if (type === 'Comment') return;
		for (const [key, value] of Object.entries(node)) {
			if (key === 'expression' || key === 'test' || key === 'declaration' || key === 'key') {
				if (value && typeof value === 'object' && 'start' in value) addCode(value as SvelteNode);
				continue;
			}
			if (typeof value === 'object')
				visit(value, inAttribute || type === 'Attribute' || type === 'StyleDirective');
		}
	};
	visit(root.fragment, false);
	for (const script of [root.instance, root.module]) {
		if (!script) continue;
		const content = script.content as unknown as { start: number; end: number };
		const offset = lineAt(content.start) - 1;
		for (const { line, text } of scanTypeScript(source.slice(content.start, content.end)))
			findings.push({ line: line + offset, text });
	}
	return findings.sort((a, b) => a.line - b.line);
}

/** All source files that may contain texts; the language files themselves are left out. */
export function sourceFiles(root = 'src'): string[] {
	return fs
		.readdirSync(root, { recursive: true, encoding: 'utf8' })
		.map((file) => path.posix.join(root, file.replaceAll('\\', '/')))
		.filter((file) => /\.(ts|svelte)$/.test(file) && !file.startsWith('src/lib/i18n/'))
		.sort();
}

export function scanFile(file: string): Finding[] {
	const source = fs.readFileSync(file, 'utf8');
	return file.endsWith('.svelte') ? scanSvelte(source) : scanTypeScript(source, file);
}
