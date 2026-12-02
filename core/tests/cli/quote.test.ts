import { describe, expect, test } from 'bun:test';
import { toQuote } from '../../cli/helpers/quote.ts';
import { createCountEngine } from '../../src/engines/count.ts';
import { runNode } from '../helpers/cli.ts';

/** Characters by their code points, so the file holds no escape a tool could rewrite. */
const char = (...codes: number[]): string => String.fromCodePoint(...codes);

/** Text as ASCII alone, every other UTF-16 unit written as a `\u` escape, so it passes through a command line unchanged. */
const toAscii = (text: string): string =>
	text
		.split('')
		.map((unit) => {
			const code = unit.charCodeAt(0);
			return code >= 32 && code < 127 ? unit : `${'\\'}u${code.toString(16).padStart(4, '0')}`;
		})
		.join('');

const ELLIPSIS = char(0x2026);
const FAMILY = char(0x1f469, 0x200d, 0x1f469, 0x200d, 0x1f467);
const FLAG = char(0x1f1eb, 0x1f1f7);
const THUMB = char(0x1f44d, 0x1f3fd);
const ACUTE = char(0x301);
const HEART = char(0x2764, 0xfe0f);
/** Hangul jamo: three letters a reader sees as one syllable, and a count as three chars. */
const HAN = char(0x1112, 0x1161, 0x11ab);
/** `a`, a zero-width joiner, and `b`: one char to a count, two characters to a reader. */
const JOINED = `a${char(0x200d)}b`;
/** The Arabic number sign, a format character, before `a`: two chars to a count, one character to a reader. */
const NUMBER_SIGN = `${char(0x600)}a`;
/** KA, the virama mark, and SSA: two chars to a count, the virama adding none. */
const KSSA = char(0x915, 0x94d, 0x937);

/** The cut quote of each line, as `toQuote` prints it and `JSON.parse` reads it back. */
const shownOf = (line: string): string => JSON.parse(toQuote(line));

/** Lines cut by a count's chars, or left whole, where a cut by what a reader sees as one character would differ. */
const BY_CHARS: [string, string, string][] = [
	[
		'decomposed Hangul, 150 chars, is cut',
		HAN.repeat(50),
		`${HAN.repeat(40).slice(0, 119)}${ELLIPSIS}`
	],
	['120 joined pairs, 120 chars, stays whole', JOINED.repeat(120), JOINED.repeat(120)],
	[
		'a number sign before each letter, 140 chars, is cut',
		NUMBER_SIGN.repeat(70),
		`${NUMBER_SIGN.repeat(59)}${char(0x600)}${ELLIPSIS}`
	],
	[
		'an Indic conjunct, two chars each, is cut after its virama',
		KSSA.repeat(70),
		`${KSSA.repeat(59)}${char(0x915, 0x94d)}${ELLIPSIS}`
	]
];

/** Lines whose cut falls on each kind of char the count engine joins, and some it leaves whole. */
const AT_THE_CUT: [string, string, string][] = [
	['300 letters', 'a'.repeat(300), `${'a'.repeat(119)}${ELLIPSIS}`],
	['exactly 120 chars', 'b'.repeat(120), 'b'.repeat(120)],
	['121 chars', 'b'.repeat(121), `${'b'.repeat(119)}${ELLIPSIS}`],
	[
		'a joined emoji as char 119',
		`${'a'.repeat(118)}${FAMILY}bbb`,
		`${'a'.repeat(118)}${FAMILY}${ELLIPSIS}`
	],
	[
		'an accent on char 119',
		`${'a'.repeat(118)}e${ACUTE}bbb`,
		`${'a'.repeat(118)}e${ACUTE}${ELLIPSIS}`
	],
	['a flag as char 119', `${'a'.repeat(118)}${FLAG}bbb`, `${'a'.repeat(118)}${FLAG}${ELLIPSIS}`],
	[
		'a flag as char 120, cut away whole',
		`${'a'.repeat(119)}${FLAG}b`,
		`${'a'.repeat(119)}${ELLIPSIS}`
	],
	[
		'a skin tone on char 119',
		`${'a'.repeat(118)}${THUMB}bbb`,
		`${'a'.repeat(118)}${THUMB}${ELLIPSIS}`
	],
	[
		'a variation selector on char 119',
		`${'a'.repeat(118)}${HEART}bbb`,
		`${'a'.repeat(118)}${HEART}${ELLIPSIS}`
	],
	['120 accented letters', `e${ACUTE}`.repeat(120), `e${ACUTE}`.repeat(120)],
	['whitespace around', `\t  ${'c'.repeat(120)}  `, 'c'.repeat(120)]
];

describe('toQuote', () => {
	test.each(BY_CHARS)(
		'cut by a count chars, not by what a reader sees: %s',
		(_name, line, shown) => {
			expect(shownOf(line)).toBe(shown);
		}
	);

	test.each(AT_THE_CUT)(
		'%s: more than 120 chars is cut where char 120 starts and ended with an ellipsis',
		(_name, line, shown) => {
			expect(shownOf(line)).toBe(shown);
		}
	);

	test('a cut quote holds exactly 120 chars by the count engine, its ellipsis included, and an uncut one at most 120', async () => {
		const count = createCountEngine();
		for (const [, line] of [...BY_CHARS, ...AT_THE_CUT]) {
			const shown = shownOf(line);
			const chars = await count(shown, 'chars');
			if (shown.endsWith(ELLIPSIS)) expect(chars).toBe(120);
			expect(chars).toBeLessThanOrEqual(120);
		}
	});

	test('on Node, the quotes of code points both runtimes classify alike are the strings Bun gives', () => {
		const lines = [
			...[...BY_CHARS, ...AT_THE_CUT].map(([, line]) => line),
			`${char(0x1b)}[31mred${char(0x1b)}[0m ${char(0)}${char(0x7f)}${char(0x9b)}2J${char(0x202e)}x${char(0x2028)}y`,
			'say "hi" \\ there'
		];
		const script = `import { toQuote } from '{{dist}}cli/helpers/quote.js';
const lines = JSON.parse(${JSON.stringify(toAscii(JSON.stringify(lines)))});
console.log(JSON.stringify(lines.map(toQuote)));`;
		expect(JSON.parse(runNode(script))).toEqual(lines.map(toQuote));
	});

	test('on Node, a line of 140,000,000 letters is quoted from its first 121 chars, with no array as long as the line', () => {
		const script = `import { toQuote } from '{{dist}}cli/helpers/quote.js';
console.log(toQuote('a'.repeat(140000000)));`;
		expect(JSON.parse(runNode(script))).toBe(`${'a'.repeat(119)}${ELLIPSIS}`);
	});
});

describe('toQuote code point bound', () => {
	const ZWJ = char(0x200d);

	/** The code points of a text. */
	const pointsOf = (text: string): number => Array.from(text).length;

	test.each<[string, string, string]>([
		[
			'one letter and a million marks, one char',
			`a${ACUTE.repeat(1_000_000)}`,
			`a${ACUTE.repeat(478)}`
		],
		[
			'a joiner chain of 2,001 code points, one char',
			`a${`${ZWJ}b`.repeat(1000)}`,
			`a${`${ZWJ}b`.repeat(239)}`
		],
		[
			'120 letters of six code points each',
			`e${ACUTE.repeat(5)}`.repeat(120),
			`${`e${ACUTE.repeat(5)}`.repeat(79)}e${ACUTE.repeat(4)}`
		],
		['481 code points in one char', `a${ACUTE.repeat(480)}`, `a${ACUTE.repeat(478)}`]
	])(
		'%s: more than 480 code points is cut where code point 480 starts, whatever its chars',
		(_name, line, kept) => {
			const shown: string = JSON.parse(toQuote(line));
			expect(shown).toBe(`${kept}${ELLIPSIS}`);
			expect(pointsOf(shown)).toBe(480);
		}
	);

	test('exactly 480 code points in at most 120 chars stay whole', () => {
		const line = `a${ACUTE.repeat(479)}`;
		expect(JSON.parse(toQuote(line))).toBe(line);
	});

	test('when char 120 starts before code point 480, the cut is at char 120', () => {
		const line = `${'a'.repeat(119)}b${ACUTE.repeat(1000)}c`;
		expect(JSON.parse(toQuote(line))).toBe(`${'a'.repeat(119)}${ELLIPSIS}`);
	});

	test('a printed quote stays short whatever the line: at most 480 code points, each escaped in at most six characters, and its quotes', () => {
		for (const line of [
			`a${ACUTE.repeat(1_000_000)}`,
			`a${`${ZWJ}b`.repeat(100_000)}`,
			char(0x1b).repeat(10_000),
			`${FLAG}${char(0x1f3fb).repeat(100_000)}`
		])
			expect(toQuote(line).length).toBeLessThanOrEqual(480 * 6 + 2);
	});
});
