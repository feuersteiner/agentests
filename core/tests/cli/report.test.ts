import { describe, expect, test } from 'bun:test';
import { createReport } from '../../cli/helpers/report.ts';
import type { AgentTestUsage } from '../../src/engines/types.ts';

/** The report line after adding `usages` in order. */
const toLine = (usages: AgentTestUsage[]): string => {
	const report = createReport();
	for (const usage of usages) report.add(usage);
	return report.toLine();
};

/** Every order of `items`. */
const orders = <T>(items: T[]): T[][] =>
	items.length <= 1
		? [items]
		: items.flatMap((item, index) =>
				orders([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest])
			);

describe('createReport', () => {
	test('starts at zero model calls and zero tokens', () => {
		expect(toLine([])).toBe('Report: 0 model call(s), 0 input token(s), 0 output token(s).');
	});

	test('counts each call and sums its input and output tokens', () => {
		const usages = [
			{ inputTokens: 100, outputTokens: 1 },
			{ inputTokens: 250, outputTokens: 2 },
			{ inputTokens: 0, outputTokens: 0 }
		];
		expect(toLine(usages)).toBe('Report: 3 model call(s), 350 input token(s), 3 output token(s).');
	});

	test('gives the same line whatever order the calls answer in', () => {
		const usages = [
			{ inputTokens: 7, outputTokens: 1 },
			{ inputTokens: 11, outputTokens: 2 },
			{ inputTokens: 13, outputTokens: 3 },
			{ inputTokens: 17, outputTokens: 4 }
		];
		const lines = new Set(orders(usages).map(toLine));
		expect([...lines]).toEqual(['Report: 4 model call(s), 48 input token(s), 10 output token(s).']);
	});

	test('says a count is not reported, never a partial sum, when any call lacks it', () => {
		expect(
			toLine([
				{ inputTokens: 100, outputTokens: 1 },
				{ inputTokens: undefined, outputTokens: 2 }
			])
		).toBe('Report: 2 model call(s), input tokens not reported, 3 output token(s).');
		expect(toLine([{ inputTokens: undefined, outputTokens: undefined }])).toBe(
			'Report: 1 model call(s), input tokens not reported, output tokens not reported.'
		);
	});

	test('holds no line with two spaces in a row, so it never reads as a finding', () => {
		expect(toLine([{ inputTokens: 1, outputTokens: undefined }])).not.toContain('  ');
	});
});
