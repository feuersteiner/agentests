import { toLines } from '../sources/index.ts';
import type { AgentTestEngine } from './types.ts';

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A word segment that is a word: it holds a letter or a digit, so a number is a word on every runtime. */
const WORD = /[\p{L}\p{N}]/u;

/** A grapheme that is a line ending: `\r\n`, `\n`, or a lone `\r`. */
const LINE_ENDING = /^(\r\n|\r|\n)$/;

/** How each unit counts a text. */
const UNITS: Record<string, (input: string) => number> = {
	/** Lines, a final line ending adding none, blank lines kept. */
	lines: (input) => toLines(input).length,
	/** Word segments holding a letter or a digit, so punctuation, spaces, and symbols are not words. */
	words: (input) =>
		Array.from(words.segment(input)).filter(({ segment }) => WORD.test(segment)).length,
	/** Grapheme clusters, so an emoji or an accented letter is one, line endings left out. */
	chars: (input) =>
		Array.from(graphemes.segment(input)).filter(({ segment }) => !LINE_ENDING.test(segment)).length
};

/** Returns how many of the unit the input holds, `lines`, `words`, or `chars`; the highest count among a list of units. */
export const createCountEngine = (): AgentTestEngine => async (input, criteria) =>
	Math.max(...[criteria].flat().map((unit) => UNITS[unit]!(input)));
