import { describe, expect, test } from 'bun:test';
import { createWordEngine } from '../../src/engines/word.ts';
import { runNode } from '../helpers/cli.ts';
import type { AgentTestParam } from '../../src/types.ts';

type Case = [word: AgentTestParam, input: string, count: number];

/** Each case's count by the word engine in process, under Bun. */
const countInProcess = async (cases: Case[]): Promise<number[]> => {
	const word = createWordEngine();
	return Promise.all(cases.map(([criteria, input]) => word(input, criteria)));
};

/** Each case's count by the built word engine on Node, with the given environment. */
const countOnNode = (cases: Case[], env: Record<string, string> = {}): number[] =>
	JSON.parse(
		runNode(
			[
				"import { createWordEngine } from '{{dist}}src/engines/word.js';",
				'const word = createWordEngine();',
				`const cases = ${JSON.stringify(cases)};`,
				'console.log(JSON.stringify(await Promise.all(cases.map(([criteria, input]) => word(input, criteria)))));'
			].join('\n'),
			env
		)
	) as number[];

const WHOLE: Case[] = [
	['TODO', 'TODOS TODO_ XTODO TODO2 (TODO) TODO: -TODO-', 3],
	['sum', 'résumé', 0],
	['caf', 'café', 0],
	['na', 'naïve', 0],
	['TODO', 'éTODO TODOé', 0],
	['a', 'año España a', 1],
	['кот', 'Кот котик кот', 2],
	['test', 'テストtest test', 1],
	['x', 'x-y x_y 1x x1', 1],
	['e', 'e\u0301 e', 1],
	['日本', '日本語 日本', 1],
	['test', '𝐀test', 0],
	['x', '𩕄x', 0],
	['i', '𖹀i', 0],
	['TODO', '\u{E0100}TODO', 0],
	['TODO', '𝟎TODO', 0],
	['TODO', 'TODO𝟎', 0],
	['TODO', 'TODO\u{E0100}', 0],
	['TODO', 'TODO𝐀', 0],
	['test', '𝐀 test 𝐀', 1],
	['𝐀', '𝐀𝐀 𝐀', 1],
	['x', 'x½ x² x5', 2]
];

const CASE: Case[] = [
	['todo', 'TODO, Todo, todo, tOdO', 4],
	['é', 'É é', 2],
	['σ', 'Σ σ ς', 3],
	['ß', 'ss SS ß ẞ', 2],
	['i', 'I i İ ı', 2],
	['straße', 'STRASSE Straße', 1],
	['kırmızı', 'KIRMIZI', 0],
	['İstanbul', 'istanbul', 0],
	['istanbul', 'İSTANBUL', 0],
	['ılık', 'Ilık ILIK ılık', 1],
	['I', 'ı', 0],
	['i', 'İ', 0],
	['ı', 'ı I i', 1],
	['İ', 'İ i I', 1],
	['ISTANBUL', 'istanbul', 1],
	['𐐀', '𐐨', 1],
	['ſ', 's S', 2],
	['k', 'K K', 2]
];

const LITERAL: Case[] = [
	['click here', 'Click here, or CLICK HERE, not click  here', 2],
	['a.b', 'a.b axb', 1],
	['C++', 'C++ and C and c++', 2],
	['(beta)', '(beta) beta', 1],
	['$5', 'costs $5, not $50', 1],
	['a|b', 'a|b a b', 1]
];

const LISTS: Case[] = [
	[['foo', 'bar'], 'foo foo bar', 2],
	[['bar', 'foo'], 'foo foo bar', 2]
];

const ALL = [...WHOLE, ...CASE, ...LITERAL, ...LISTS];

describe('word engine', () => {
	test('a word matches whole: no letter, mark, digit or connector of any script right before or after it', async () => {
		expect(await countInProcess(WHOLE)).toEqual(WHOLE.map(([, , count]) => count));
	});

	test('a word matches in any case under Unicode simple case folding, never a fold to several letters', async () => {
		expect(await countInProcess(CASE)).toEqual(CASE.map(([, , count]) => count));
	});

	test('a word or phrase is matched literally, spaces and regular expression characters as written', async () => {
		expect(await countInProcess(LITERAL)).toEqual(LITERAL.map(([, , count]) => count));
	});

	test('a list of words returns the highest count among them', async () => {
		expect(await countInProcess(LISTS)).toEqual(LISTS.map(([, , count]) => count));
	});

	test('the built engine on Node gives every pinned count, in any host locale', () => {
		const expected = ALL.map(([, , count]) => count);
		expect(countOnNode(ALL)).toEqual(expected);
		expect(countOnNode(ALL, { LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' })).toEqual(expected);
	});
});

describe('word engine on long input', () => {
	test('scans a single word of 5,000,000 code points under Bun and on Node', () => {
		const word = createWordEngine();
		const long = 'ж'.repeat(5_000_000);
		return word(`${long} ж`, 'ж').then((count) => {
			expect(count).toBe(1);
			const out = runNode(
				[
					"import { createWordEngine } from '{{dist}}src/engines/word.js';",
					"console.log(await createWordEngine()('ж'.repeat(5000000) + ' ж', 'ж'));"
				].join('\n')
			);
			expect(out).toBe('1');
		});
	});
});
