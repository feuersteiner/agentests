import type { AgentTestEngines } from '../engines/types.ts';
import type { AgentTestBounds } from '../types.ts';
import type { AgentTestCount, AgentTestMentions } from './types.ts';

/** The units the count engine counts itself; `mentions` goes to the word or grep engine. */
const UNITS = ['lines', 'words', 'chars'] as const;

/** Each unit's name as a breach writes it, for a count of 1 and for any other count. */
const NAMES: Record<keyof AgentTestCount, [string, string]> = {
	lines: ['line', 'lines'],
	words: ['word', 'words'],
	chars: ['char', 'chars'],
	mentions: ['mention', 'mentions']
};

/**
 * The bound `count` breaks, as the count, the unit, and that bound, such as `412 lines, max 200`,
 * or undefined when it keeps them: equal to `exactly`, else neither below `min` nor above `max`.
 */
const toBreach = (
	count: number,
	unit: keyof AgentTestCount,
	{ min, max, exactly }: AgentTestBounds
): string | undefined => {
	const [one, many] = NAMES[unit];
	const counted = `${count} ${count === 1 ? one : many}`;
	if (exactly !== undefined)
		return count === exactly ? undefined : `${counted}, exactly ${exactly}`;
	if (min !== undefined && count < min) return `${counted}, min ${min}`;
	if (max !== undefined && count > max) return `${counted}, max ${max}`;
	return undefined;
};

/** Checks what an input holds against the bounds of a `count`. */
export class CountOrchestrator {
	constructor(private readonly engines: AgentTestEngines) {}

	/** True when the input keeps the bounds of every unit the count gives, `breaks` finding none. */
	public readonly run = async (count: AgentTestCount, input: string): Promise<boolean> =>
		(await this.breaks(count, input)).length === 0;

	/**
	 * Each bound the input breaks, in the order `lines`, `words`, `chars`, `mentions`, as the count,
	 * the unit, and the bound, such as `412 lines, max 200`; empty when it keeps them all. Every unit
	 * the count gives is counted, all at once: `lines`, `words`, and `chars` by the count engine,
	 * `mentions` by the word or grep engine.
	 */
	public readonly breaks = async (count: AgentTestCount, input: string): Promise<string[]> => {
		const checks = [
			...UNITS.flatMap((unit) => {
				const bounds = count[unit];
				return bounds
					? [this.engines.count(input, unit).then((n) => toBreach(n, unit, bounds))]
					: [];
			}),
			...(count.mentions ? [this.breaksMentions(input, count.mentions)] : [])
		];
		return (await Promise.all(checks)).filter((breach) => breach !== undefined);
	};

	/**
	 * The bound the input's mentions break, or undefined when they keep it. Each item of a list is
	 * counted on its own, so it means exactly what it means alone, and the counts are added, so text
	 * two items both match counts once for each: each `word` by the word engine, each `pattern` by
	 * the grep engine.
	 */
	private readonly breaksMentions = async (
		input: string,
		mentions: AgentTestMentions
	): Promise<string | undefined> => {
		const [engine, items] =
			mentions.pattern === undefined
				? [this.engines.word, [mentions.word ?? []].flat()]
				: [this.engines.grep, [mentions.pattern].flat()];
		const counts = await Promise.all(items.map((item) => engine(input, item)));
		return toBreach(
			counts.reduce((sum, each) => sum + each, 0),
			'mentions',
			mentions
		);
	};
}
