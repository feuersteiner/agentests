import { describe, expect, test } from 'bun:test';
import { createCountEngine } from '../../src/engines/count.ts';
import { runNode } from '../helpers/cli.ts';
import type { AgentTestParam } from '../../src/types.ts';

type Case = [input: string, unit: AgentTestParam, count: number];

const expectCounts = async (cases: Case[]): Promise<void> => {
	const count = createCountEngine();
	for (const [input, unit, expected] of cases) expect(await count(input, unit)).toBe(expected);
};

/** Counts by the built count engine on Node, with the given environment, one number per case. */
const countOnNode = (cases: Case[], env: Record<string, string> = {}): number[] =>
	JSON.parse(
		runNode(
			[
				"import { createCountEngine } from '{{dist}}src/engines/count.js';",
				'const count = createCountEngine();',
				`const cases = ${JSON.stringify(cases)};`,
				'console.log(JSON.stringify(await Promise.all(cases.map(([input, unit]) => count(input, unit)))));'
			].join('\n'),
			env
		)
	) as number[];

const LINES: Case[] = [
	['', 'lines', 0],
	['one', 'lines', 1],
	['one\n', 'lines', 1],
	['one\ntwo', 'lines', 2],
	['one\n\nthree\n', 'lines', 3],
	['\n', 'lines', 1],
	['one\r\ntwo\rthree\n', 'lines', 3]
];

const WORDS: Case[] = [
	['', 'words', 0],
	['   ', 'words', 0],
	['Hello, world!', 'words', 2],
	["It's 3.5 times, isn't it?", 'words', 5],
	['key:value', 'words', 2],
	['TODO:fix this', 'words', 3],
	['a:b:c', 'words', 3],
	['mailto:me', 'words', 2],
	['EU:n', 'words', 2],
	['a：b', 'words', 2],
	['Set key:value pairs', 'words', 4],
	['well-known', 'words', 2],
	['a.b', 'words', 2],
	['1,000.50', 'words', 1],
	['3.5.', 'words', 1],
	["l'homme", 'words', 1],
	['l’homme', 'words', 1],
	["rock 'n' roll", 'words', 3],
	["don''t", 'words', 2],
	['foo_bar', 'words', 1],
	['naïve café', 'words', 2],
	['e\u0301te', 'words', 1],
	['Привет, мир', 'words', 2],
	['日本語のテキストです', 'words', 1],
	['日本語 テキスト', 'words', 2],
	// Only decimal digits are word characters: ½, Ⅻ and ² are numbers, not digits, so only x is a word.
	['½ Ⅻ x²', 'words', 1],
	['½', 'words', 0],
	['½.½', 'words', 0],
	['① 〇', 'words', 0],
	['x½', 'words', 1],
	['٣.٤ ३,४', 'words', 2],
	['𝟎.𝟏', 'words', 1],
	['𝟎,𝟏', 'words', 1],
	['𝟎.5', 'words', 1],
	['𑁦.𑁧', 'words', 1],
	['𞥐.𞥑', 'words', 1],
	['x𝟎.5', 'words', 1],
	['𝟘.𝟙 𝟚,𝟛', 'words', 2],
	['𝐀test 𩕄x', 'words', 2],
	['a\u{E0100}b', 'words', 1],
	["𝐀'𝐁", 'words', 1],
	['a.𝟎', 'words', 2],
	['👍 ok', 'words', 1],
	['- * # ---', 'words', 0],
	['one\ntwo\n\nthree', 'words', 3]
];

const CHARS: Case[] = [
	['', 'chars', 0],
	['abc', 'chars', 3],
	['e\u0301', 'chars', 1],
	['é', 'chars', 1],
	['👍🏽', 'chars', 1],
	['👨\u200D👩\u200D👧', 'chars', 1],
	['🇫🇮', 'chars', 1],
	['🇫🇮🇸🇪', 'chars', 2],
	['🇫', 'chars', 1],
	['1\uFE0F\u20E3', 'chars', 1],
	['❤\uFE0F', 'chars', 1],
	['🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}', 'chars', 1],
	['\uFEFFabc', 'chars', 3],
	['ab\n', 'chars', 2],
	['a\r\nb\rc\n', 'chars', 3],
	['a b', 'chars', 3],
	['\t', 'chars', 1],
	['한', 'chars', 1],
	['\u1100\u1161', 'chars', 2],
	['क्ष', 'chars', 2],
	['key:value', 'chars', 9],
	['🇫\u0301🇮', 'chars', 2],
	['🇫\u200D🇮🇸', 'chars', 2],
	['\u200Da', 'chars', 1],
	['a\n\u200Db', 'chars', 2],
	['a\u200Db', 'chars', 1],
	['👍🏽\u200D🦰', 'chars', 1],
	['\u{E0001}', 'chars', 0],
	['\u{E0001}a\u{E0020}', 'chars', 1],
	['\u{E0100}a', 'chars', 1],
	['𝐀𩕄', 'chars', 2]
];

const ALL = [...LINES, ...WORDS, ...CHARS];

describe('count engine', () => {
	test('lines: a final line ending adds no line, blank lines count, and empty text has none', async () => {
		await expectCounts(LINES);
	});

	test('words: runs of letters, marks, digits and connectors of any script, joined across one apostrophe or one . or , between digits; a colon or hyphen ends one', async () => {
		await expectCounts(WORDS);
	});

	test('chars: code points, with line endings, marks, skin-tone modifiers, tags and the byte order mark adding none, a joiner joining, and a flag one', async () => {
		await expectCounts(CHARS);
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

describe('count engine on Node', () => {
	test('the built engine on Node gives every pinned count that Bun gives in process', () => {
		expect(countOnNode(ALL)).toEqual(ALL.map(([, , count]) => count));
	});

	test.each(['tr_TR.UTF-8', 'fi_FI.UTF-8', 'ja_JP.UTF-8', 'de_CH.UTF-8'])(
		'the counts do not change with the host locale %s',
		(locale) => {
			expect(countOnNode(ALL, { LANG: locale, LC_ALL: locale })).toEqual(
				ALL.map(([, , count]) => count)
			);
		}
	);
});

/** How many code points the long-run tests use: past the 4,194,810 at which a regular expression's matches of one unbroken word overflowed Node's stack. */
const LONG = 5_000_000;

describe('count engine on long input', () => {
	test(`counts a single word of ${LONG} code points, ${LONG} combining marks, and a long astral word under Bun`, async () => {
		const count = createCountEngine();
		expect(await count('ж'.repeat(LONG), 'words')).toBe(1);
		expect(await count('ж'.repeat(LONG), 'chars')).toBe(LONG);
		expect(await count(`a${'\u0301'.repeat(LONG)}`, 'chars')).toBe(1);
		expect(await count(`a${'\u0301'.repeat(LONG)}`, 'words')).toBe(1);
		expect(await count('𝐀'.repeat(LONG / 2), 'words')).toBe(1);
		expect(await count('ж\n'.repeat(LONG / 2), 'lines')).toBe(LONG / 2);
	});

	test(`counts the same long inputs on Node without overflowing its stack`, () => {
		const out = runNode(
			[
				"import { createCountEngine } from '{{dist}}src/engines/count.js';",
				'const count = createCountEngine();',
				`const LONG = ${LONG};`,
				"const results = [await count('ж'.repeat(LONG), 'words'), await count('ж'.repeat(LONG), 'chars'), await count('a' + '\\u0301'.repeat(LONG), 'chars'), await count('a' + '\\u0301'.repeat(LONG), 'words'), await count('𝐀'.repeat(LONG / 2), 'words'), await count('ж\\n'.repeat(LONG / 2), 'lines')];",
				'console.log(JSON.stringify(results));'
			].join('\n')
		);
		expect(JSON.parse(out)).toEqual([1, LONG, 1, 1, 1, LONG / 2]);
	});
});
