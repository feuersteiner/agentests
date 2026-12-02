import { isWordCharacter } from './count.ts';
import type { AgentTestEngine } from './types.ts';

/** The one code point of a text, or undefined when it has none or several. */
const single = (text: string): number | undefined => {
	const code = text.codePointAt(0);
	return code !== undefined && text.length === (code > 0xffff ? 2 : 1) ? code : undefined;
};

/** Turkish dotted capital I (U+0130) and dotless small i (U+0131), which fold only to themselves. */
const TURKISH = new Set([0x130, 0x131]);

const folded = new Map<number, number>();

/**
 * A code point folded for case: mapped to upper case, then that to lower case, by the locale-free
 * `toUpperCase` and `toLowerCase`, a step whose mapping gives more than one code point leaving its
 * input as it was; `İ` and `ı` fold only to themselves.
 */
export const fold = (code: number): number => {
	let result = folded.get(code);
	if (result === undefined) {
		if (TURKISH.has(code)) result = code;
		else {
			const upper = single(String.fromCodePoint(code).toUpperCase()) ?? code;
			result = single(String.fromCodePoint(upper).toLowerCase()) ?? upper;
		}
		folded.set(code, result);
	}
	return result;
};

/** The code points of a text, folded. */
const toFolded = (text: string): number[] => Array.from(text, (each) => fold(each.codePointAt(0)!));

/** For each prefix of the word, the length of its longest proper prefix that is also its suffix. */
const toFailure = (word: number[]): number[] => {
	const failure = [0];
	for (let index = 1, length = 0; index < word.length; index += 1) {
		while (length > 0 && word[index] !== word[length]) length = failure[length - 1]!;
		if (word[index] === word[length]) length += 1;
		failure.push(length);
	}
	return failure;
};

/**
 * How many times a word or phrase appears in the input whole and in any case, in one pass: its
 * code points, folded, equal the input's, folded, with no word character right before or after it;
 * appearances never overlap, each found from the left after the one before.
 */
const countWord = (input: string, word: number[], failure: number[]): number => {
	const size = word.length;
	/** Whether each of the last `size + 1` code points is a word character, by position. */
	const wordy: boolean[] = new Array<boolean>(size + 1).fill(false);
	let count = 0;
	let matched = 0;
	let position = 0;
	let end = 0;
	/** The start of an appearance that waits for the code point after it, or -1. */
	let pending = -1;
	const accept = (after: boolean): void => {
		const before = pending > 0 && wordy[(pending - 1) % (size + 1)]!;
		if (!before && !after && pending >= end) {
			count += 1;
			end = pending + size;
		}
		pending = -1;
	};
	for (let index = 0; index < input.length;) {
		const code = input.codePointAt(index)!;
		index += code > 0xffff ? 2 : 1;
		const isWord = isWordCharacter(code);
		if (pending !== -1) accept(isWord);
		wordy[position % (size + 1)] = isWord;
		const current = fold(code);
		while (matched > 0 && current !== word[matched]) matched = failure[matched - 1]!;
		if (current === word[matched]) matched += 1;
		if (matched === size) {
			pending = position - size + 1;
			matched = failure[size - 1]!;
		}
		position += 1;
	}
	if (pending !== -1) accept(false);
	return count;
};

/**
 * Returns how many times a word or phrase appears whole, with no word character right before or
 * after it, in any case as `fold` maps it, its spaces and other code points as written; the
 * highest count among a list of words.
 */
export const createWordEngine = (): AgentTestEngine => {
	const words = new Map<string, { word: number[]; failure: number[] }>();
	return async (input, criteria) =>
		Math.max(
			...[criteria].flat().map((text) => {
				let compiled = words.get(text);
				if (!compiled) {
					const word = toFolded(text);
					compiled = { word, failure: toFailure(word) };
					words.set(text, compiled);
				}
				return countWord(input, compiled.word, compiled.failure);
			})
		);
};
