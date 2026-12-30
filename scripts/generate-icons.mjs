// Renders the files of all app icons from src/lib/assets/app-icons/*.svg into static/icons/.
// Run with: node scripts/generate-icons.mjs
// (only needed when a drawing changes; the generated files are committed)
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { ICON_VERSION } from '../src/lib/app-icon.ts';
import { APP_NAME } from '../src/lib/app-name.ts';

const SOURCE = 'src/lib/assets/app-icons';
const TARGET = 'static/icons';

// Full squares without transparent corners: the iPhone and the Mac round them themselves.
const PNGS = [
	{ file: 'apple-touch-icon.png', size: 180 },
	{ file: 'icon-192.png', size: 192 },
	{ file: 'icon-512.png', size: 512 }
];

const manifest = (icon) => ({
	id: '/',
	name: APP_NAME,
	short_name: APP_NAME,
	description: 'Haushaltsbuch und Vermögensübersicht',
	lang: 'de',
	start_url: '/',
	scope: '/',
	display: 'standalone',
	background_color: '#000000',
	theme_color: '#000000',
	icons: [
		{
			src: `/icons/${icon}/icon-192.png?v=${ICON_VERSION}`,
			sizes: '192x192',
			type: 'image/png',
			purpose: 'any'
		},
		{
			src: `/icons/${icon}/icon-512.png?v=${ICON_VERSION}`,
			sizes: '512x512',
			type: 'image/png',
			purpose: 'any'
		},
		{
			src: `/icons/${icon}/icon-512.png?v=${ICON_VERSION}`,
			sizes: '512x512',
			type: 'image/png',
			purpose: 'maskable'
		}
	]
});

/** Browsers show the icon in the tab as it is, so this one brings its own round corners. */
const rounded = (svg) =>
	svg
		.replace(
			/(<svg[^>]*>)/,
			'$1<clipPath id="corners"><rect width="512" height="512" rx="115"/></clipPath><g clip-path="url(#corners)">'
		)
		.replace('</svg>', '</g></svg>');

await rm(TARGET, { recursive: true, force: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
for (const source of (await readdir(SOURCE)).sort()) {
	const icon = source.replace('.svg', '');
	const svg = await readFile(`${SOURCE}/${source}`, 'utf8');
	const folder = `${TARGET}/${icon}`;
	await mkdir(folder, { recursive: true });
	await writeFile(`${folder}/favicon.svg`, rounded(svg));
	await writeFile(
		`${folder}/manifest.webmanifest`,
		JSON.stringify(manifest(icon), null, '\t') + '\n'
	);
	for (const { file, size } of PNGS) {
		const page = await browser.newPage({ viewport: { width: size, height: size } });
		await page.setContent(
			`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
		);
		await page.screenshot({ path: `${folder}/${file}` });
		await page.close();
	}
	console.log('wrote', folder);
}
await browser.close();
