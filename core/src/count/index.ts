import type { AgentTestEngines } from '../engines/types.ts';
import type { AgentTestBounds } from '../types.ts';
import type { AgentTestCount, AgentTestMentions } from './types.ts';

/** The units the count engine counts itself; `mentions` goes to the word or grep engine. */
const UNITS = ['lines', 'words', 'chars'] as const;

/** True when `count` keeps the bounds: equal to `exactly`, else neither below `min` nor above `max`. */
const keeps = (count: number, { min, max, exactly }: AgentTestBounds): boolean =>
	exactly !== undefined
		? count === exactly
		: (min === undefined || count >= min) && (max === undefined || count <= max);

/** Checks what an input holds against the bounds of a `count`. */
export class CountOrchestrator {
	constructor(private readonly engines: AgentTestEngines) {}

	/** True when the input keeps the bounds of every unit the count gives: `lines`, `words`, and `chars` counted by the count engine, `mentions` by the word or grep engine. */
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

	/**
	 * True when the input's mentions keep their bounds. Each item of a list is counted on its own,
	 * so it means exactly what it means alone, and the counts are added, so text two items both
	 * match counts once for each: each `word` by the word engine, each `pattern` by the grep engine.
	 */
	private readonly keepsMentions = async (
		input: string,
		mentions: AgentTestMentions
	): Promise<boolean> => {
		const [engine, items] =
			mentions.pattern === undefined
				? [this.engines.word, [mentions.word ?? []].flat()]
				: [this.engines.grep, [mentions.pattern].flat()];
		const counts = await Promise.all(items.map((item) => engine(input, item)));
		return keeps(
			counts.reduce((sum, each) => sum + each, 0),
			mentions
		);
	};
}
