import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_ICON_LABELS, APP_ICONS, appIconPath, ICON_VERSION } from '#lib/app-icon.ts';
import { APP_NAME } from '#lib/app-name.ts';

/** The generated file behind an address of an icon. */
const fileOf = (address: string) => `static${address.split('?')[0]}`;

/** Width, height and colour type from the header of a PNG file. */
function png(address: string) {
	const file = readFileSync(fileOf(address));
	return { width: file.readUInt32BE(16), height: file.readUInt32BE(20), colorType: file[25] };
}
const OPAQUE = 2;

describe('app icons', () => {
	it('has a drawing and generated files for every icon, and nothing else', () => {
		const names = [...APP_ICONS].sort();
		expect(readdirSync('src/lib/assets/app-icons').sort()).toEqual(names.map((n) => `${n}.svg`));
		expect(readdirSync('static/icons').sort()).toEqual(names);
		expect(Object.keys(APP_ICON_LABELS).sort()).toEqual(names);
	});

	it.each(APP_ICONS)('%s: right sizes, no transparent corners (iOS paints them black)', (icon) => {
		expect(png(appIconPath(icon, 'apple-touch-icon.png'))).toEqual({
			width: 180,
			height: 180,
			colorType: OPAQUE
		});
		const manifest = JSON.parse(
			readFileSync(fileOf(appIconPath(icon, 'manifest.webmanifest')), 'utf8')
		);
		// the same app for the device, whichever icon is picked
		expect(manifest).toMatchObject({
			id: '/',
			start_url: '/',
			scope: '/',
			name: APP_NAME,
			short_name: APP_NAME
		});
		for (const entry of manifest.icons) {
			// a changed drawing needs a new address, also inside the manifest
			expect(entry.src).toMatch(new RegExp(`\\?v=${ICON_VERSION}$`));
			const size = Number(entry.sizes.split('x')[0]);
			expect(png(entry.src)).toEqual({ width: size, height: size, colorType: OPAQUE });
		}
	});
});
