import { forEachChar } from '../../src/engines/index.ts';

/** The most chars a printed quote holds, as a count's `chars` counts them, its ellipsis included. */
const QUOTE_CHARS = 120;

/**
 * What `JSON.stringify` leaves unescaped that a terminal may act on or show out of order: DEL,
 * the C1 controls, the line and paragraph separators, and the bidirectional marks and controls.
 */
const UNSAFE =
	/[\u{7f}-\u{9f}\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu;

/**
 * The most code points a printed quote holds, its ellipsis included, however few chars they make,
 * so code points that add no char, such as a long run of marks, cannot make it long.
 */
const QUOTE_POINTS = 480;

/** Where a text's code point `QUOTE_POINTS` starts, and where the one after it starts. */
interface PointCut {
	cut: number;
	end: number;
}

/** Where a text's char `QUOTE_CHARS` starts, when it has one, and whether a char follows it. */
interface CharCut {
	cut: number | undefined;
	more: boolean;
}

/**
 * Where code point `QUOTE_POINTS` of the text starts and where the next one starts, or undefined
 * when the text holds no more than `QUOTE_POINTS`; it scans no further than that next code point.
 */
const toPointCut = (text: string): PointCut | undefined => {
	let points = 0;
	let cut = 0;
	for (let index = 0; index < text.length;) {
		points += 1;
		if (points === QUOTE_POINTS) cut = index;
		if (points > QUOTE_POINTS) return { cut, end: index };
		index += text.codePointAt(index)! > 0xffff ? 2 : 1;
	}
	return undefined;
};

/**
 * Where char `QUOTE_CHARS` of the text starts, as a count's `chars` counts them, and whether a
 * char follows it; it scans no further than that next char.
 */
const toCharCut = (text: string): CharCut => {
	let chars = 0;
	let cut: number | undefined;
	forEachChar(text, (start) => {
		chars += 1;
		if (chars === QUOTE_CHARS) cut = start;
		return chars > QUOTE_CHARS;
	});
	return { cut, more: chars > QUOTE_CHARS };
};

/**
 * Where the text is cut, or undefined when it is short enough: a text of more than `QUOTE_POINTS`
 * code points is cut where its char `QUOTE_CHARS` or its code point `QUOTE_POINTS` starts,
 * whichever comes first; a shorter one of more than `QUOTE_CHARS` chars, where its char
 * `QUOTE_CHARS` starts. It reads the chars of its first `QUOTE_POINTS` code points at most.
 */
const toCut = (text: string): number | undefined => {
	const points = toPointCut(text);
	if (points === undefined) {
		const chars = toCharCut(text);
		return chars.more ? chars.cut : undefined;
	}
	return Math.min(toCharCut(text.slice(0, points.end)).cut ?? points.cut, points.cut);
};

/**
 * A line's text as one safe printed field: trimmed of whitespace as `String.prototype.trim` trims
 * it; when it holds more than `QUOTE_CHARS` chars, as a count's `chars` counts them, or more than
 * `QUOTE_POINTS` code points, cut where its char `QUOTE_CHARS` or its code point `QUOTE_POINTS`
 * starts, whichever comes first, and ended with `…`, so a code point that adds no char stays with
 * the char before it unless the code point bound falls between them; then written as a JSON
 * string, with every control and the code points `UNSAFE` names escaped, so it stays on one line,
 * moves no cursor, and parses back with `JSON.parse`.
 */
export const toQuote = (text: string): string => {
	const trimmed = text.trim();
	const cut = toCut(trimmed);
	const shown = cut === undefined ? trimmed : `${trimmed.slice(0, cut)}…`;
	return JSON.stringify(shown).replace(
		UNSAFE,
		(character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
	);
};
