import { CountOrchestrator } from '../count/index.ts';
import type { AgentTestEngines } from '../engines/types.ts';
import type { Source } from '../sources/index.ts';
import type { AgentTestSelect, AgentTestSelectFilters } from './types.ts';

/** The decide score a source needs to be selected. */
const THRESHOLD = 0.5;

/** Picks the sources a Test inspects. */
export class SelectOrchestrator {
	private readonly count: CountOrchestrator;

	constructor(private readonly engines: AgentTestEngines) {
		this.count = new CountOrchestrator(engines);
	}

	/** The sources the Test's select keeps, in input order, each once however many selectors keep it; every source when the Test has no select. */
	public readonly run = async (
		select: AgentTestSelect | undefined,
		sources: Source[]
	): Promise<Source[]> => {
		console.log(`Selecting among ${sources.length} source(s)`);
		const selectors = select === undefined || Array.isArray(select) ? select : [select];
		const flagged = selectors
			? await Promise.all(sources.map((source) => this.isFlagged(source, selectors)))
			: sources.map(() => true);
		const selected = sources.filter((_, index) => flagged[index]);
		console.log(`${selected.length} of ${sources.length} source(s) selected`);
		return selected;
	};

	/**
	 * Flagged, meaning selected for the Test, when the source passes glob, then grep, then count, then
	 * decide of at least one selector; a map of filters is one selector. Each selector stops at its
	 * first failing filter. The free filters go first: glob, grep, and count of every selector in list
	 * order, and a selector without decide passing them flags the source with no model call. Only
	 * then the decide of each selector that passed them, in list order, stopping at the first that
	 * keeps the source, and skipping a decide already asked about this source. A flagged source is
	 * logged.
	 */
	private readonly isFlagged = async (
		source: Source,
		selectors: AgentTestSelectFilters[]
	): Promise<boolean> => {
		const reached: AgentTestSelectFilters[] = [];
		for (const selector of selectors) {
			if (
				!(await this.passesGlob(source, selector)) ||
				!(await this.passesGrep(source, selector)) ||
				!(await this.passesCount(source, selector))
			)
				continue;
			if (selector.decide === undefined) return this.flag(source);
			reached.push(selector);
		}
		const asked = new Set<string>();
		for (const selector of reached) {
			const question = JSON.stringify(selector.decide);
			if (asked.has(question)) continue;
			asked.add(question);
			if (await this.passesDecide(source, selector)) return this.flag(source);
		}
		return false;
	};

	/** Logs the source as selected. */
	private readonly flag = (source: Source): true => {
		console.log(`${source.path} has been selected`);
		return true;
	};

	/** Passes when the selector has no glob or the source path matches it. */
	private readonly passesGlob = async (
		source: Source,
		{ glob }: AgentTestSelectFilters
	): Promise<boolean> => {
		if (glob === undefined) return true;
		return (await this.engines.glob(source.path, glob)) === 1;
	};

	/** Passes when the selector has no grep or the content matches it at least once. */
	private readonly passesGrep = async (
		source: Source,
		{ grep }: AgentTestSelectFilters
	): Promise<boolean> => {
		if (grep === undefined) return true;
		return (await this.engines.grep(source.open(), grep)) > 0;
	};

	/** Passes when the selector has no count or the content keeps every bound of it. */
	private readonly passesCount = async (
		source: Source,
		{ count }: AgentTestSelectFilters
	): Promise<boolean> => {
		if (count === undefined) return true;
		return this.count.run(count, source.open());
	};

	/** Passes when the selector has no decide or the content scores at least the threshold. */
	private readonly passesDecide = async (
		source: Source,
		{ decide }: AgentTestSelectFilters
	): Promise<boolean> => {
		if (decide === undefined) return true;
		return (await this.engines.decide(source.open(), decide)) >= THRESHOLD;
	};
}
