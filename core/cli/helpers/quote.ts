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
 * Where the text is cut: the start of its char `QUOTE_CHARS`, as a count's `chars` counts them,
 * when it holds more than `QUOTE_CHARS` chars, else undefined. It scans only as far as char
 * `QUOTE_CHARS` + 1 and keeps nothing but that one index and a tally.
 */
const toCut = (text: string): number | undefined => {
	let chars = 0;
	let last: number | undefined;
	let cut: number | undefined;
	forEachChar(text, (start) => {
		chars += 1;
		if (chars === QUOTE_CHARS) last = start;
		if (chars > QUOTE_CHARS) cut = last;
		return chars > QUOTE_CHARS;
	});
	return cut;
};

/**
 * A line's text as one safe printed field: trimmed of whitespace as `String.prototype.trim` trims
 * it; when it holds more than `QUOTE_CHARS` chars, as a count's `chars` counts them, cut where its
 * char `QUOTE_CHARS` starts and ended with `…`, so a code point that adds no char stays with the
 * char before it; then written as a JSON string, with every control and the code points `UNSAFE`
 * names escaped, so it stays on one line, moves no cursor, and parses back with `JSON.parse`.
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
