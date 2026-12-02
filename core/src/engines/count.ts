import type { AgentTestEngine } from './types.ts';

/*
 * Every count here is one pass over the code points of the text, each code point classified on its
 * own by a test of that one code point: no regular expression looks behind or ahead, uses a
 * backreference or ignores case, and no match is collected, so a count takes linear time, constant
 * extra memory, and the same result on every runtime and in every locale.
 */

/** Whether a code point is in a class, each code point tested once and remembered. */
const toClass = (pattern: RegExp): ((code: number) => boolean) => {
	const known = new Map<number, boolean>();
	return (code) => {
		let member = known.get(code);
		if (member === undefined) {
			member = pattern.test(String.fromCodePoint(code));
			known.set(code, member);
		}
		return member;
	};
};

/** A decimal digit (Unicode `Nd`), of any script. */
const isDigit = toClass(/^\p{Nd}$/u);

/** A mark (Unicode `M`), such as an accent or a variation selector. */
const isMark = toClass(/^\p{M}$/u);

/** A word character: a letter (`L`), a mark (`M`), a decimal digit (`Nd`), or connector punctuation (`Pc`) such as `_`, of any script. */
export const isWordCharacter = toClass(/^[\p{L}\p{M}\p{Nd}\p{Pc}]$/u);

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const APOSTROPHE = 0x27;
const RIGHT_SINGLE_QUOTATION_MARK = 0x2019;
const FULL_STOP = 0x2e;
const COMMA = 0x2c;
const ZERO_WIDTH_JOINER = 0x200d;
const BYTE_ORDER_MARK = 0xfeff;

/** A line ending code point: `\n` or `\r`. */
const isLineEnding = (code: number): boolean => code === LINE_FEED || code === CARRIAGE_RETURN;

/** A regional indicator, U+1F1E6 to U+1F1FF. */
const isRegionalIndicator = (code: number): boolean => code >= 0x1f1e6 && code <= 0x1f1ff;

/** A code point that adds no char: a mark, an emoji skin-tone modifier (U+1F3FB to U+1F3FF), a tag character (U+E0001 to U+E007F), or the byte order mark (U+FEFF). */
const isSilent = (code: number): boolean =>
	isMark(code) ||
	(code >= 0x1f3fb && code <= 0x1f3ff) ||
	(code >= 0xe0001 && code <= 0xe007f) ||
	code === BYTE_ORDER_MARK;

/** The number of UTF-16 code units of a code point. */
const width = (code: number): number => (code > 0xffff ? 2 : 1);

/**
 * Calls `onChar` with the index of the first code unit of each char, in order, in one pass, and
 * stops at once when it returns true. Every code point starts a char except: a line ending; a
 * silent code point; a zero-width joiner; the code point right after a joiner when a char comes
 * before the joiner on its line; and a regional indicator right after an unpaired regional
 * indicator, which pairs with it into one char (a flag).
 */
export const forEachChar = (
	input: string,
	onChar: (start: number) => boolean | undefined
): void => {
	let lineHasChar = false;
	let joined = false;
	let unpaired = false;
	for (let index = 0; index < input.length;) {
		const code = input.codePointAt(index)!;
		const start = index;
		index += width(code);
		const regional = isRegionalIndicator(code);
		if (isLineEnding(code)) {
			lineHasChar = joined = unpaired = false;
			continue;
		}
		if (code === ZERO_WIDTH_JOINER) {
			joined = lineHasChar;
			unpaired = false;
			continue;
		}
		if (joined) {
			joined = unpaired = false;
			continue;
		}
		if (isSilent(code)) {
			unpaired = false;
			continue;
		}
		if (regional && unpaired) {
			unpaired = false;
			continue;
		}
		unpaired = regional;
		lineHasChar = true;
		if (onChar(start) === true) return;
	}
};

/** The chars of a text, as `forEachChar` finds them. */
const toChars = (input: string): number => {
	let chars = 0;
	forEachChar(input, () => {
		chars += 1;
	});
	return chars;
};

/** The lines of a text: one per line ending (`\r\n` being one), plus a last line without an ending. */
const toLineCount = (input: string): number => {
	let lines = 0;
	for (let index = 0; index < input.length; index += 1) {
		const code = input.charCodeAt(index);
		if (code === CARRIAGE_RETURN && input.charCodeAt(index + 1) === LINE_FEED) index += 1;
		if (isLineEnding(code)) lines += 1;
	}
	const last = input.charCodeAt(input.length - 1);
	return input.length > 0 && !isLineEnding(last) ? lines + 1 : lines;
};

/**
 * The words of a text, in one pass: a word is a run of word characters, joined across one
 * apostrophe (`'` or `’`) between two word characters, or one `.` or `,` between two decimal
 * digits; any other code point ends it.
 */
const toWords = (input: string): number => {
	let words = 0;
	let inWord = false;
	let previous = -1;
	let pending = -1;
	for (let index = 0; index < input.length;) {
		const code = input.codePointAt(index)!;
		index += width(code);
		const word = isWordCharacter(code);
		if (pending !== -1) {
			const joins =
				pending === APOSTROPHE || pending === RIGHT_SINGLE_QUOTATION_MARK ? word : isDigit(code);
			pending = -1;
			if (joins) {
				previous = code;
				continue;
			}
			inWord = false;
		}
		if (word) {
			if (!inWord) words += 1;
			inWord = true;
		} else if (
			inWord &&
			(code === APOSTROPHE ||
				code === RIGHT_SINGLE_QUOTATION_MARK ||
				((code === FULL_STOP || code === COMMA) && isDigit(previous)))
		)
			pending = code;
		else inWord = false;
		previous = code;
	}
	return words;
};

/** How each unit counts a text. */
const UNITS: Record<string, (input: string) => number> = {
	lines: toLineCount,
	words: toWords,
	chars: toChars
};

/** Returns how many of the unit the input holds, `lines`, `words`, or `chars`; the highest count among a list of units. */
export const createCountEngine = (): AgentTestEngine => async (input, criteria) =>
	Math.max(...[criteria].flat().map((unit) => UNITS[unit]!(input)));
