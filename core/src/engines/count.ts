import { toLines } from '../sources/index.ts';
import type { AgentTestEngine } from './types.ts';

/** A word character: a letter, a mark, a digit, or a connector such as `_`. */
export const WORD_CHARACTER = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';

/**
 * A word: a run of word characters, joined across one apostrophe (`'` or `’`) between word
 * characters, or one `.` or `,` between digits; any other character ends it.
 */
const WORD = new RegExp(
	`${WORD_CHARACTER}+(?:(?:['’]|(?<=\\p{N})[.,](?=\\p{N}))${WORD_CHARACTER}+)*`,
	'gu'
);

/** A code point that adds no char: a mark, an emoji skin-tone modifier, a tag character, or the byte order mark. */
const SILENT = /^(?:\p{M}|[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\u{FEFF}])$/u;

/** A regional indicator, two of which make a flag. */
const REGIONAL = /^[\u{1F1E6}-\u{1F1FF}]$/u;

/** The zero-width joiner, which joins the next code point into the char before it. */
const JOINER = '‍';

/**
 * Chars, by code point: line endings and silent code points add nothing, a zero-width joiner and
 * the code point after it add nothing, and a pair of regional indicators adds one; every other code
 * point adds one.
 */
const toChars = (input: string): number => {
	let chars = 0;
	let joined = false;
	let regional = false;
	for (const point of input) {
		if (point === '\n' || point === '\r') {
			joined = regional = false;
			continue;
		}
		if (point === JOINER) {
			joined = true;
			continue;
		}
		if (joined || SILENT.test(point)) {
			joined = false;
			continue;
		}
		const paired: boolean = REGIONAL.test(point) && regional;
		regional = REGIONAL.test(point) && !paired;
		if (!paired) chars += 1;
	}
	return chars;
};

/** How each unit counts a text, by rules of this package alone, so no runtime's segmentation or locale changes a count. */
const UNITS: Record<string, (input: string) => number> = {
	/** Lines, a final line ending adding none, blank lines kept. */
	lines: (input) => toLines(input).length,
	/** Words, as `WORD` defines them. */
	words: (input) => Array.from(input.matchAll(WORD)).length,
	chars: toChars
};

/** Returns how many of the unit the input holds, `lines`, `words`, or `chars`; the highest count among a list of units. */
export const createCountEngine = (): AgentTestEngine => async (input, criteria) =>
	Math.max(...[criteria].flat().map((unit) => UNITS[unit]!(input)));
