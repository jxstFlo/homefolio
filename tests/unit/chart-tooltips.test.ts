import { describe, expect, it } from 'vitest';
import { donutChart, escapeHtml, sankeyChart } from '../../src/lib/charts.ts';
import type { ChartColors } from '../../src/lib/components/Chart.svelte';

describe('names in chart tooltips', () => {
	const colors = {} as ChartColors;
	const evil = '<img src=x onerror="alert(1)">';

	it('escapes everything that means something in HTML', () => {
		expect(escapeHtml(`<b>"Tom" & 'Jerry'</b>`)).toBe(
			'&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;'
		);
		expect(escapeHtml('Bäcker Müller')).toBe('Bäcker Müller');
	});

	it('shows names as text, not as HTML', () => {
		const donut = donutChart([])(colors) as { tooltip: { formatter: (p: unknown) => string } };
		expect(donut.tooltip.formatter({ name: evil, value: 100, data: { shareBp: 1 } })).not.toContain(
			'<img'
		);
		const flow = sankeyChart({ nodes: [], links: [] })(colors) as typeof donut;
		const node = { dataType: 'node', name: evil, value: 100, data: {} };
		expect(flow.tooltip.formatter(node)).not.toContain('<img');
		const edge = { ...node, dataType: 'edge', data: { source: evil, target: evil } };
		expect(flow.tooltip.formatter(edge)).not.toContain('<img');
	});
});
