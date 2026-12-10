import type { Judgy } from 'judgy';
import { DirectorySource, TextSource } from 'simpfs';
import type { Source } from 'simpfs';
import { glob, matches } from '../engines/index.ts';
import { selectPrompt } from './prompt.ts';
import type { AgentTestSelector, AgentTestTarget } from './types.ts';

/** Picks the sources a Test judges. */
export class SelectOrchestrator {
	constructor(private readonly judgy: Judgy) {}

	/**
	 * The sources of the target's kind that any selector keeps, in input order.
	 * `from` runs first, then `matches`, both locally. A source that a selector without `is` keeps
	 * costs no call; otherwise one `judgy.tag` call asks every remaining `is` at once.
	 */
	public readonly run = async (
		target: AgentTestTarget,
		selectors: readonly AgentTestSelector[],
		sources: readonly Source[]
	): Promise<Source[]> => {
		const candidates = sources.filter((source) => this.isTarget(source, target));
		const kept = await Promise.all(
			candidates.map((source) => this.isKept(source, target, selectors))
		);
		return candidates.filter((_, index) => kept[index]);
	};

	/** A `file` Test judges text files; a `dir` Test judges folders. */
	private readonly isTarget = (source: Source, target: AgentTestTarget): boolean =>
		target === 'dir' ? source instanceof DirectorySource : source instanceof TextSource;

	/** Kept when a selector passes locally with no `is`, or the model says yes to one `is`. */
	private readonly isKept = async (
		source: Source,
		target: AgentTestTarget,
		selectors: readonly AgentTestSelector[]
	): Promise<boolean> => {
		const passed = selectors.filter((selector) => this.passesLocally(source, selector));
		if (passed.some((selector) => selector.is === undefined)) return true;
		if (passed.length === 0) return false;
		const tags = Object.fromEntries(
			passed.map(({ id, is = '' }) => [id, selectPrompt(target, is)])
		);
		return (await this.judgy.tag(source.content, tags)).length > 0;
	};

	/** Passes when a `from` glob matches the path and `matches`, if any, hits a line. */
	private readonly passesLocally = (source: Source, selector: AgentTestSelector): boolean =>
		glob(source.path, selector.from) &&
		(selector.matches === undefined || matches(this.linesOf(source), selector.matches).length > 0);

	/** The lines of a text file, or of a folder's outline. */
	private readonly linesOf = (source: Source): readonly string[] =>
		source instanceof TextSource ? source.lines : source.content.split('\n');
}
