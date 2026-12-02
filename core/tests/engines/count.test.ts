import { describe, expect, test } from 'bun:test';
import { createCountEngine } from '../../src/engines/count.ts';
import type { AgentTestParam } from '../../src/types.ts';

type Case = [input: string, unit: AgentTestParam, count: number];

const expectCounts = async (cases: Case[]): Promise<void> => {
	const count = createCountEngine();
	for (const [input, unit, expected] of cases) expect(await count(input, unit)).toBe(expected);
};

describe('count engine', () => {
	test('lines: a final line ending adds no line, blank lines count, and empty text has none', async () => {
		await expectCounts([
			['', 'lines', 0],
			['one', 'lines', 1],
			['one\n', 'lines', 1],
			['one\ntwo', 'lines', 2],
			['one\n\nthree\n', 'lines', 3],
			['\n', 'lines', 1],
			['one\r\ntwo\rthree\n', 'lines', 3]
		]);
	});

	test('words: the word segments holding a letter or a digit, so punctuation, spaces and symbols are not words and a number is', async () => {
		await expectCounts([
			['', 'words', 0],
			['   ', 'words', 0],
			['Hello, world!', 'words', 2],
			["It's 3.5 times, isn't it?", 'words', 5],
			['one\ntwo\n\nthree', 'words', 3],
			['- * # ---', 'words', 0],
			['3.5 and 42', 'words', 3],
			['👍 ok', 'words', 1]
		]);
	});

	test('chars: grapheme clusters, so an emoji or an accented letter is one, and line endings are left out', async () => {
		await expectCounts([
			['', 'chars', 0],
			['abc', 'chars', 3],
			['é', 'chars', 1],
			['👍🏽', 'chars', 1],
			['👨‍👩‍👧', 'chars', 1],
			['ab\n', 'chars', 2],
			['a\r\nb\rc\n', 'chars', 3],
			['a b', 'chars', 3],
			['\t', 'chars', 1]
		]);
	});

	test('a list of units returns the highest count among them', async () => {
		await expectCounts([
			['one two three\nfour\n', ['lines', 'words'], 4],
			['one two three\nfour\n', ['lines', 'chars'], 17]
		]);
	});

	test('the same engine counts many inputs independently', async () => {
		const count = createCountEngine();
		expect(await Promise.all(['a', 'a b', 'a b c'].map((input) => count(input, 'words')))).toEqual([
			1, 2, 3
		]);
	});
});
