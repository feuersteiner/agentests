import { describe, expect, test } from 'bun:test';
import { CountOrchestrator } from '../../src/count/index.ts';
import { createCountEngine } from '../../src/engines/count.ts';
import { createGrepEngine } from '../../src/engines/grep.ts';
import { createWordEngine } from '../../src/engines/word.ts';
import { stubEngines } from '../helpers/engines.ts';
import type { AgentTestCount } from '../../src/count/types.ts';

/** An orchestrator over the real count, word, and grep engines, recording their calls; decide is never stubbed, so any model call rejects. */
const toOrchestrator = () => {
	const { engines, calls } = stubEngines({
		count: createCountEngine(),
		grep: createGrepEngine(),
		word: createWordEngine()
	});
	return { orchestrator: new CountOrchestrator(engines), calls };
};

/** Whether the input keeps the count. */
const keeps = (count: AgentTestCount, input: string): Promise<boolean> =>
	toOrchestrator().orchestrator.run(count, input);

describe('CountOrchestrator bounds', () => {
	test.each([
		[0, true],
		[1, true],
		[2, true],
		[3, false]
	])('max: 2 with %p line(s) keeps it: %p', async (lines, expected) => {
		expect(await keeps({ lines: { max: 2 } }, 'x\n'.repeat(lines))).toBe(expected);
	});

	test.each([
		[0, false],
		[1, false],
		[2, true],
		[3, true]
	])('min: 2 with %p line(s) keeps it: %p', async (lines, expected) => {
		expect(await keeps({ lines: { min: 2 } }, 'x\n'.repeat(lines))).toBe(expected);
	});

	test.each([
		[1, false],
		[2, true],
		[3, false]
	])('exactly: 2 with %p line(s) keeps it: %p', async (lines, expected) => {
		expect(await keeps({ lines: { exactly: 2 } }, 'x\n'.repeat(lines))).toBe(expected);
	});

	test.each([
		[1, false],
		[2, true],
		[4, true],
		[5, false]
	])('min: 2 and max: 4 with %p line(s) keeps it: %p', async (lines, expected) => {
		expect(await keeps({ lines: { min: 2, max: 4 } }, 'x\n'.repeat(lines))).toBe(expected);
	});

	test('max: 0 and exactly: 0 keep only an input with none', async () => {
		expect(await keeps({ words: { max: 0 } }, '')).toBe(true);
		expect(await keeps({ words: { exactly: 0 } }, ' ,.')).toBe(true);
		expect(await keeps({ words: { max: 0 } }, 'one')).toBe(false);
	});

	test('min: 0 keeps every input', async () => {
		expect(await keeps({ chars: { min: 0 } }, '')).toBe(true);
		expect(await keeps({ chars: { min: 0 } }, 'anything')).toBe(true);
	});

	test('every unit given must keep its bounds: one broken bound breaks the count', async () => {
		const count: AgentTestCount = { lines: { max: 2 }, words: { max: 3 }, chars: { max: 100 } };
		expect(await keeps(count, 'one two\nthree\n')).toBe(true);
		expect(await keeps(count, 'one two\nthree four\n')).toBe(false);
		expect(await keeps(count, 'one\ntwo\nthree\n')).toBe(false);
		expect(await keeps({ ...count, mentions: { word: 'two', max: 0 } }, 'one two\n')).toBe(false);
	});
});

describe('CountOrchestrator engine calls', () => {
	test('lines, words, and chars each go to the count engine with their unit, and never to a model', async () => {
		const { orchestrator, calls } = toOrchestrator();
		await orchestrator.run(
			{ lines: { max: 9 }, words: { max: 9 }, chars: { max: 99 } },
			'one two\n'
		);
		expect(calls).toEqual([
			{ engine: 'count', input: 'one two\n', criteria: 'lines' },
			{ engine: 'count', input: 'one two\n', criteria: 'words' },
			{ engine: 'count', input: 'one two\n', criteria: 'chars' }
		]);
	});

	test('each pattern of a list goes to the grep engine on its own, as written', async () => {
		const { orchestrator, calls } = toOrchestrator();
		await orchestrator.run({ mentions: { pattern: ['foo', 'ba+r'], max: 1 } }, 'foo baar');
		expect(calls).toEqual([
			{ engine: 'grep', input: 'foo baar', criteria: 'foo' },
			{ engine: 'grep', input: 'foo baar', criteria: 'ba+r' }
		]);
	});

	test('each word of a list goes to the word engine on its own, as written', async () => {
		const { orchestrator, calls } = toOrchestrator();
		await orchestrator.run({ mentions: { word: ['foo', 'C++'], max: 1 } }, 'foo C++');
		expect(calls).toEqual([
			{ engine: 'word', input: 'foo C++', criteria: 'foo' },
			{ engine: 'word', input: 'foo C++', criteria: 'C++' }
		]);
	});
});

describe('CountOrchestrator mentions', () => {
	/** The number of mentions, found as the smallest `max` the input keeps. */
	const mentions = async (
		spec: { word?: string | string[]; pattern?: string | string[] },
		input: string
	) => {
		for (let max = 0; max < 20; max += 1)
			if (await keeps({ mentions: { ...spec, max } }, input)) return max;
		throw new Error('More than 19 mentions');
	};

	test('a word matches in any case', async () => {
		expect(await mentions({ word: 'todo' }, 'TODO, Todo, todo, tOdO')).toBe(4);
		expect(await mentions({ word: 'TODO' }, 'todo')).toBe(1);
	});

	test('a word matches only whole: no letter, digit, or underscore right before or after it', async () => {
		expect(await mentions({ word: 'TODO' }, 'TODOS TODO_ XTODO TODO2 (TODO) TODO: -TODO-')).toBe(3);
	});

	test('a word matches only whole next to letters of any script, as the docs promise', async () => {
		expect(await mentions({ word: 'sum' }, 'résumé')).toBe(0);
		expect(await mentions({ word: 'caf' }, 'café')).toBe(0);
		expect(await mentions({ word: 'na' }, 'naïve')).toBe(0);
		expect(await mentions({ word: 'TODO' }, 'éTODO TODOé')).toBe(0);
		expect(await mentions({ word: 'a' }, 'año España a')).toBe(1);
		expect(await mentions({ word: 'кот' }, 'котик кот')).toBe(1);
		expect(await mentions({ word: 'test' }, 'テストtest test')).toBe(1);
		expect(await mentions({ word: 'x' }, 'x-y x_y 1x x1')).toBe(1);
	});

	test('a word is matched literally, its regular expression characters escaped', async () => {
		expect(await mentions({ word: 'a.b' }, 'a.b axb')).toBe(1);
		expect(await mentions({ word: 'C++' }, 'C++ and C and c++')).toBe(2);
		expect(await mentions({ word: '(beta)' }, '(beta) beta')).toBe(1);
		expect(await mentions({ word: '$5' }, 'costs $5, not $50')).toBe(1);
	});

	test('a phrase matches as a whole, in any case', async () => {
		expect(
			await mentions({ word: 'click here' }, 'Click here, or CLICK HERE, not click there')
		).toBe(2);
	});

	test('a word with letters outside ASCII matches in any case', async () => {
		expect(await mentions({ word: 'élan' }, 'Élan, ÉLAN, élan')).toBe(3);
	});

	test('a list of words is counted together, not as the highest among them', async () => {
		expect(await mentions({ word: ['foo', 'bar'] }, 'foo foo bar bar')).toBe(4);
		expect(await keeps({ mentions: { word: ['foo', 'bar'], max: 3 } }, 'foo foo bar bar')).toBe(
			false
		);
	});

	test('a pattern matches as written, case-sensitively', async () => {
		expect(await mentions({ pattern: 'TODO' }, 'TODO todo TODOS')).toBe(2);
		expect(await mentions({ pattern: '\\bTODO\\b' }, 'TODO todo TODOS')).toBe(1);
	});

	test('a list of patterns is counted together: each counted on its own, the counts added', async () => {
		expect(await mentions({ pattern: ['foo', 'ba+r'] }, 'foo baar bar foo')).toBe(4);
	});

	test('in a list, each pattern means what it means alone: a backreference points at its own group', async () => {
		const fox = 'The quick brown fox jumps over the lazy dog.';
		expect(await mentions({ pattern: '\\b(\\w+)\\s+\\1\\b' }, fox)).toBe(0);
		expect(await mentions({ pattern: ['(TODO|FIXME)', '\\b(\\w+)\\s+\\1\\b'] }, fox)).toBe(0);
		expect(await mentions({ pattern: '(a)\\1' }, 'a')).toBe(0);
		expect(await mentions({ pattern: ['(b)', '(a)\\1'] }, 'a')).toBe(0);
		expect(await mentions({ pattern: ['(b)', '(a)\\1'] }, 'b aa')).toBe(2);
	});

	test('in a list, two patterns may name a group alike, and each counts alone', async () => {
		expect(await mentions({ pattern: ['(?<w>foo)', '(?<w>bar)'] }, 'foo bar bar')).toBe(3);
		expect(await mentions({ pattern: ['(?<w>o)\\k<w>', '(?<w>a)\\k<w>'] }, 'oo aa ab')).toBe(2);
	});

	test('text two items of a list both match counts once for each', async () => {
		expect(await mentions({ pattern: ['foo', 'foo bar'] }, 'foo bar')).toBe(2);
		expect(await mentions({ word: ['foo', 'foo bar'] }, 'foo bar')).toBe(2);
		expect(await mentions({ pattern: ['TODO', 'TODO'] }, 'TODO')).toBe(2);
	});

	test('overlapping matches count once each, without overlap', async () => {
		expect(await mentions({ pattern: 'aa' }, 'aaaa')).toBe(2);
		expect(await mentions({ pattern: 'aa' }, 'aaa')).toBe(1);
		expect(await mentions({ pattern: 'aba' }, 'ababa')).toBe(1);
	});

	test('a pattern can match across lines of the input it is given', async () => {
		expect(await mentions({ pattern: 'end\\nstart' }, 'end\nstart\nend\nstart')).toBe(2);
		expect(await mentions({ pattern: '^#' }, '# one\n# two')).toBe(1);
	});

	test('a backreference counts repeated words, as Vale repetition does', async () => {
		expect(
			await mentions({ pattern: '\\b(\\w+)\\s+\\1\\b' }, 'This is is a test of the the rule.')
		).toBe(2);
	});

	test('min: 1 needs at least one mention, as Vale occurrence does', async () => {
		expect(await keeps({ mentions: { word: 'license', min: 1 } }, 'MIT License')).toBe(true);
		expect(await keeps({ mentions: { word: 'license', min: 1 } }, 'All rights reserved')).toBe(
			false
		);
	});
});

describe('CountOrchestrator.breaks', () => {
	/** The bounds the input breaks. */
	const breaks = (count: AgentTestCount, input: string): Promise<string[]> =>
		toOrchestrator().orchestrator.breaks(count, input);

	test.each<[string, AgentTestCount, string, string[]]>([
		['max, broken', { lines: { max: 200 } }, 'x\n'.repeat(412), ['412 lines, max 200']],
		['min, broken', { lines: { min: 20 } }, 'x\n'.repeat(3), ['3 lines, min 20']],
		['exactly, above', { lines: { exactly: 1 } }, 'x\ny\n', ['2 lines, exactly 1']],
		['exactly, below', { words: { exactly: 3 } }, 'one', ['1 word, exactly 3']],
		['min and max, below min', { words: { min: 2, max: 4 } }, 'one', ['1 word, min 2']],
		['min and max, above max', { words: { min: 2, max: 4 } }, 'a b c d e', ['5 words, max 4']],
		['chars', { chars: { max: 3 } }, 'four', ['4 chars, max 3']],
		['one char', { chars: { min: 2 } }, 'é', ['1 char, min 2']],
		['mentions', { mentions: { word: 'TODO', max: 1 } }, 'TODO todo', ['2 mentions, max 1']],
		['no mention', { mentions: { word: 'license', min: 1 } }, 'MIT', ['0 mentions, min 1']],
		['kept', { lines: { max: 2 }, words: { min: 1 } }, 'one\n', []]
	])('%s', async (_name, count, input, expected) => {
		expect(await breaks(count, input)).toEqual(expected);
	});

	test('names every broken unit in the order lines, words, chars, mentions, and leaves out the kept ones', async () => {
		const count: AgentTestCount = {
			mentions: { pattern: 'x', max: 0 },
			chars: { max: 100 },
			words: { max: 1 },
			lines: { max: 1 }
		};
		expect(await breaks(count, 'x y\nz\n')).toEqual([
			'2 lines, max 1',
			'3 words, max 1',
			'1 mention, max 0'
		]);
	});

	test('run keeps exactly where breaks finds nothing, with the same engine calls', async () => {
		const count: AgentTestCount = { words: { max: 2 }, mentions: { word: 'TODO', max: 0 } };
		for (const input of ['one two', 'one two three', 'TODO', '']) {
			const kept = toOrchestrator();
			const broken = toOrchestrator();
			const keeps = await kept.orchestrator.run(count, input);
			const breaches = await broken.orchestrator.breaks(count, input);
			expect(keeps).toBe(breaches.length === 0);
			expect(kept.calls).toEqual(broken.calls);
		}
	});

	test.each<[string, AgentTestCount, string]>([
		['min', { lines: { min: 1 } }, 'NaN lines, min 1'],
		['min: 0', { words: { min: 0 } }, 'NaN words, min 0'],
		['max', { chars: { max: 2 } }, 'NaN chars, max 2'],
		['min and max', { lines: { min: 1, max: 3 } }, 'NaN lines, min 1'],
		['exactly', { words: { exactly: 0 } }, 'NaN words, exactly 0'],
		['mentions min', { mentions: { word: 'TODO', min: 1 } }, 'NaN mentions, min 1'],
		['mentions max', { mentions: { pattern: 'x', max: 0 } }, 'NaN mentions, max 0']
	])(
		'a caller engine counting NaN breaks %s, as it never keeps a bound: run returns false',
		async (_name, count, breach) => {
			const nan = () => Number.NaN;
			const { engines } = stubEngines({ count: nan, grep: nan, word: nan });
			const orchestrator = new CountOrchestrator(engines);
			expect(await orchestrator.run(count, 'text')).toBe(false);
			expect(await orchestrator.breaks(count, 'text')).toEqual([breach]);
		}
	);
});
