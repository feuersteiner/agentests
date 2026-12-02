import { WORD_CHARACTER } from './count.ts';
import type { AgentTestEngine } from './types.ts';

/** A character that means something in a regular expression. */
const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/**
 * Returns how many times a word or phrase appears whole, with no word character (a letter, mark,
 * digit, or connector such as `_`, of any script) right before or after it, in any case under
 * Unicode simple case folding, its spaces and other characters matched as written; the highest
 * count among a list of words.
 */
export const createWordEngine = (): AgentTestEngine => {
	const patterns = new Map<string, RegExp>();
	return async (input, criteria) => {
		const compiled = [criteria].flat().map((word) => {
			let matcher = patterns.get(word);
			if (!matcher) {
				matcher = new RegExp(
					`(?<!${WORD_CHARACTER})${word.replace(SPECIAL, '\\$&')}(?!${WORD_CHARACTER})`,
					'giu'
				);
				patterns.set(word, matcher);
			}
			return matcher;
		});
		return Math.max(...compiled.map((matcher) => Array.from(input.matchAll(matcher)).length));
	};
};
