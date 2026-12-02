import type { AgentTestEngines } from '../engines/types.ts';
import type { AgentTestBounds } from '../types.ts';
import type { AgentTestCount, AgentTestMentions } from './types.ts';

/** The units the count engine counts itself; `mentions` goes to the grep engine. */
const UNITS = ['lines', 'words', 'chars'] as const;

/** A character that means something in a regular expression. */
const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** True when `count` keeps the bounds: equal to `exactly`, else neither below `min` nor above `max`. */
const keeps = (count: number, { min, max, exactly }: AgentTestBounds): boolean =>
	exactly !== undefined
		? count === exactly
		: (min === undefined || count >= min) && (max === undefined || count <= max);

/** One character in any case: a class of its cases when it has a single-character lowercase and uppercase that differ, else the character itself, escaped. */
const toCaseless = (character: string): string => {
	const cases = new Set([character, character.toLowerCase(), character.toUpperCase()]);
	if (cases.size === 1 || [...cases].some((each) => each.length !== 1))
		return character.replace(SPECIAL, '\\$&');
	return `[${[...cases].join('')}]`;
};

/**
 * The one pattern the grep engine counts for `mentions`, so a list is counted together: each `word`
 * matched in any case and whole, with no ASCII letter, digit, or underscore right before or after
 * it; a `pattern` written as text as it is; a list of patterns as one alternation of them, whose
 * groups are numbered across the list.
 */
const toPattern = ({ word, pattern }: AgentTestMentions): string => {
	if (typeof pattern === 'string') return pattern;
	if (pattern !== undefined) return pattern.map((each) => `(?:${each})`).join('|');
	const words = [word ?? []].flat().map((each) => Array.from(each, toCaseless).join(''));
	return `(?<!\\w)(?:${words.join('|')})(?!\\w)`;
};

/** Checks what an input holds against the bounds of a `count`. */
export class CountOrchestrator {
	constructor(private readonly engines: AgentTestEngines) {}

	/** True when the input keeps the bounds of every unit the count gives: `lines`, `words`, and `chars` counted by the count engine, `mentions` by the grep engine on one pattern. */
	public readonly run = async (count: AgentTestCount, input: string): Promise<boolean> => {
		const checks = [
			...UNITS.flatMap((unit) => {
				const bounds = count[unit];
				return bounds ? [this.engines.count(input, unit).then((n) => keeps(n, bounds))] : [];
			}),
			...(count.mentions ? [this.keepsMentions(input, count.mentions)] : [])
		];
		return (await Promise.all(checks)).every(Boolean);
	};

	/** True when the input's matches of the mentions keep their bounds. */
	private readonly keepsMentions = async (
		input: string,
		mentions: AgentTestMentions
	): Promise<boolean> => keeps(await this.engines.grep(input, toPattern(mentions)), mentions);
}
