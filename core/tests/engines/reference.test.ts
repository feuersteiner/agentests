import { describe, expect, test } from 'bun:test';
import { createCountEngine } from '../../src/engines/count.ts';
import { createWordEngine } from '../../src/engines/word.ts';
import { runNode } from '../helpers/cli.ts';

/*
 * A second, deliberately naive implementation of the counting rules, written from the rule
 * sentences in the README, on arrays of code points with indexes, to compare with the engines on
 * random text rich in astral code points, under Bun and on Node.
 */

const isWordChar = (c: string | undefined): boolean =>
	c !== undefined && /^[\p{L}\p{M}\p{Nd}\p{Pc}]$/u.test(c);
const isDigitChar = (c: string | undefined): boolean => c !== undefined && /^\p{Nd}$/u.test(c);
const isApostrophe = (c: string | undefined): boolean => c === "'" || c === '’';

/** A word: a run of word characters, joined across one apostrophe between word characters, or one . or , between digits. */
const referenceWords = (text: string): number => {
	const cps = Array.from(text);
	let words = 0;
	let i = 0;
	while (i < cps.length) {
		if (!isWordChar(cps[i])) {
			i += 1;
			continue;
		}
		words += 1;
		let j = i;
		for (;;) {
			while (isWordChar(cps[j])) j += 1;
			const joinsApostrophe = isApostrophe(cps[j]) && isWordChar(cps[j + 1]);
			const joinsDigits =
				(cps[j] === '.' || cps[j] === ',') && isDigitChar(cps[j - 1]) && isDigitChar(cps[j + 1]);
			if (!joinsApostrophe && !joinsDigits) break;
			j += 1;
		}
		i = j;
	}
	return words;
};

const ZWJ = '‍';
const isRegional = (c: string | undefined): boolean =>
	c !== undefined && c.codePointAt(0)! >= 0x1f1e6 && c.codePointAt(0)! <= 0x1f1ff;
const isSilentChar = (c: string): boolean => {
	const code = c.codePointAt(0)!;
	return (
		/^\p{M}$/u.test(c) ||
		(code >= 0x1f3fb && code <= 0x1f3ff) ||
		(code >= 0xe0001 && code <= 0xe007f) ||
		code === 0xfeff
	);
};

/** A char: every code point except line endings, silent code points, joiners, a code point joined after a char, and the second regional indicator of a pair. */
const referenceChars = (text: string): number => {
	const cps = Array.from(text);
	const started: boolean[] = [];
	let chars = 0;
	let onLine = 0;
	const lineCountBefore: number[] = [];
	for (let i = 0; i < cps.length; i += 1) {
		const c = cps[i]!;
		lineCountBefore[i] = onLine;
		started[i] = false;
		if (c === '\n' || c === '\r') {
			onLine = 0;
			continue;
		}
		if (c === ZWJ) continue;
		if (i > 0 && cps[i - 1] === ZWJ && lineCountBefore[i - 1]! > 0) continue;
		if (isSilentChar(c)) continue;
		if (isRegional(c) && i > 0 && isRegional(cps[i - 1]) && started[i - 1]) continue;
		started[i] = true;
		chars += 1;
		onLine += 1;
	}
	return chars;
};

const one = (s: string): string | undefined => (Array.from(s).length === 1 ? s : undefined);
const referenceFold = (c: string): string => {
	if (c === 'ı' || c === 'İ') return c;
	const upper = one(c.toUpperCase()) ?? c;
	return one(upper.toLowerCase()) ?? upper;
};

/** Appearances of the word whole, folded, from the left, never overlapping. */
const referenceMentions = (text: string, word: string): number => {
	const cps = Array.from(text);
	const folded = cps.map(referenceFold);
	const target = Array.from(word).map(referenceFold);
	let count = 0;
	let i = 0;
	while (i + target.length <= cps.length) {
		const equal = target.every((c, k) => folded[i + k] === c);
		const before = i > 0 && isWordChar(cps[i - 1]);
		const after = isWordChar(cps[i + target.length]);
		if (equal && !before && !after) {
			count += 1;
			i += target.length;
		} else i += 1;
	}
	return count;
};

const PIECES = [
	'a', 'test', 'TODO', 'x', 'é', 'é', 'ж', 'Σ', 'σ', 'ς', 'ß', 'ẞ', 'ı', 'İ', 'I', 'i', '日本',
	'𝐀', '𐐀', '𐐨', '𩕄', '𖹀', '𝟎', '𝟏', '𑁦', '𞥐', '٣', '5', '½', '²', 'Ⅻ', '〇', '́',
	'\u{E0100}', '\u{1D167}', '️', '🏽', '\u{E0001}', '\u{E0020}', '\u{E007F}', '﻿',
	'‍', '🇫', '🇮', '👍', '.', ',', "'", '’', ':', '-', '_', ' ', ' ', '\n', '\r\n', '\r', '\t'
]; // prettier-ignore

const WORDS = ['test', 'TODO', 'x', 'i', 'ı', 'İ', 'I', '𝐀', '𐐀', 'a b', 'é', 'σ', 'ß', '𝟎'];

/** Seeded random strings of 1 to 24 pieces, each with a word to look for. */
const toCases = (seed: number, size: number): [string, string][] => {
	let state = seed;
	const random = (): number => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
	const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]!;
	return Array.from({ length: size }, () => {
		const length = 1 + Math.floor(random() * 24);
		const text = Array.from({ length }, () => pick(PIECES)).join('');
		return [text, pick(WORDS)];
	});
};

const CASES = toCases(20261202, 600);

/** The reference's words, chars, and mentions for each case. */
const EXPECTED = CASES.map(([text, word]) => [
	referenceWords(text),
	referenceChars(text),
	referenceMentions(text, word)
]);

describe('the engines against a naive reference of the counting rules', () => {
	test('the reference itself gives the documented examples', () => {
		expect(referenceWords("It's 3.5 times, key:value")).toBe(5);
		expect(referenceChars('👨‍👩‍👧🇫🇮é')).toBe(3);
		expect(referenceMentions('Σ σ ς ss ß', 'ς')).toBe(3);
	});

	test('under Bun, words, chars, and word mentions equal the reference on every random case', async () => {
		const count = createCountEngine();
		const word = createWordEngine();
		const actual = await Promise.all(
			CASES.map(async ([text, target]) => [
				await count(text, 'words'),
				await count(text, 'chars'),
				await word(text, target)
			])
		);
		expect(actual).toEqual(EXPECTED);
	});

	test('on Node, in a Turkish locale too, the built engines equal the reference on every random case', () => {
		const script = [
			"import { createCountEngine } from '{{dist}}src/engines/count.js';",
			"import { createWordEngine } from '{{dist}}src/engines/word.js';",
			'const count = createCountEngine();',
			'const word = createWordEngine();',
			`const cases = ${JSON.stringify(CASES)};`,
			'const out = [];',
			"for (const [text, target] of cases) out.push([await count(text, 'words'), await count(text, 'chars'), await word(text, target)]);",
			'console.log(JSON.stringify(out));'
		].join('\n');
		expect(JSON.parse(runNode(script))).toEqual(EXPECTED);
		expect(JSON.parse(runNode(script, { LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' }))).toEqual(
			EXPECTED
		);
	});
});
