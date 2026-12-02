import { CountOrchestrator } from '../count/index.ts';
import type { AgentTestEngines } from '../engines/types.ts';
import type { Source } from '../sources/index.ts';
import type { AgentTestLogListener } from '../types.ts';
import type { AgentTestSelect, AgentTestSelectFilters } from './types.ts';

/** The decide score a source needs to be selected. */
const THRESHOLD = 0.5;

/** A Test's ignore marker: its text, and the pattern that finds it whole. */
interface Marker {
	text: string;
	pattern: RegExp;
}

/**
 * The ignore marker of the Test `id`, `ignore-agentests-<id>`, matched as text anywhere in a file,
 * whatever comment syntax, if any, holds it: the tool parses no language. Matched as written, case
 * included, and whole: no letter `a` to `z` or `A` to `Z`, digit `0` to `9`, or underscore right
 * before or after it, with or without one hyphen between, so the marker of `brand` does not match
 * inside `ignore-agentests-brand-voice` or `no-ignore-agentests-brand`, while
 * `<!--ignore-agentests-brand-->` still holds it. A loaded Test id is lowercase kebab-case, never with two hyphens in a row or a
 * final one, so the marker of a longer id always goes on with a hyphen and a letter or digit. The
 * id is escaped, so a library caller's id is matched as written too, whatever characters it holds.
 */
const toMarker = (id: string): Marker => {
	const text = `ignore-agentests-${id}`;
	const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return { text, pattern: new RegExp(`(?<!\\w-?)${escaped}(?!-?\\w)`) };
};

/** Picks the sources a Test inspects, giving `onLog` its progress lines. */
export class SelectOrchestrator {
	private readonly count: CountOrchestrator;

	constructor(
		private readonly engines: AgentTestEngines,
		private readonly onLog: AgentTestLogListener = () => undefined
	) {
		this.count = new CountOrchestrator(engines);
	}

	/**
	 * The sources the Test's select keeps, in input order, each once however many selectors keep it;
	 * every source when the Test has no select. Given the Test's `id`, a file whose content holds its
	 * ignore marker is never kept, and is read for it only once the source would be kept or asked
	 * about with a decide, so it costs that Test no model call; a directory is never ignored, so a
	 * folder holding only ignored files is still kept wherever the select keeps it.
	 */
	public readonly run = async (
		select: AgentTestSelect | undefined,
		sources: Source[],
		id?: string
	): Promise<Source[]> => {
		this.onLog(`Selecting among ${sources.length} source(s)`);
		const marker = id === undefined ? undefined : toMarker(id);
		const selectors = select === undefined || Array.isArray(select) ? select : [select];
		const flagged = selectors
			? await Promise.all(sources.map((source) => this.isFlagged(source, selectors, marker)))
			: sources.map((source) => !this.isIgnored(source, marker));
		const selected = sources.filter((_, index) => flagged[index]);
		this.onLog(`${selected.length} of ${sources.length} source(s) selected`);
		return selected;
	};

	/**
	 * Flagged, meaning selected for the Test, when the source passes glob, then grep, then count, then
	 * decide of at least one selector, and is not ignored; a map of filters is one selector. Each
	 * selector stops at its first failing filter. The free filters go first: glob, grep, and count of
	 * every selector in list order, and a selector without decide passing them flags the source with
	 * no model call, unless it is ignored. Only then, unless it is ignored, the decide of each selector
	 * that passed them, in list order, stopping at the first that keeps the source, and skipping a
	 * decide already asked about this source. A flagged source is logged.
	 */
	private readonly isFlagged = async (
		source: Source,
		selectors: AgentTestSelectFilters[],
		marker: Marker | undefined
	): Promise<boolean> => {
		const reached: AgentTestSelectFilters[] = [];
		for (const selector of selectors) {
			if (
				!(await this.passesGlob(source, selector)) ||
				!(await this.passesGrep(source, selector)) ||
				!(await this.passesCount(source, selector))
			)
				continue;
			if (selector.decide === undefined)
				return !this.isIgnored(source, marker) && this.flag(source);
			reached.push(selector);
		}
		if (!reached.length || this.isIgnored(source, marker)) return false;
		const asked = new Set<string>();
		for (const selector of reached) {
			const question = JSON.stringify(selector.decide);
			if (asked.has(question)) continue;
			asked.add(question);
			if (await this.passesDecide(source, selector)) return this.flag(source);
		}
		return false;
	};

	/**
	 * Ignored when there is a marker and the source is a file whose content holds it; a directory's
	 * listing is not its own text, so a directory is never ignored. An ignored source is logged.
	 */
	private readonly isIgnored = (source: Source, marker: Marker | undefined): boolean => {
		if (marker === undefined || source.kind === 'directory' || !marker.pattern.test(source.open()))
			return false;
		this.onLog(`${source.path} has been ignored by ${marker.text}`);
		return true;
	};

	/** Logs the source as selected. */
	private readonly flag = (source: Source): true => {
		this.onLog(`${source.path} has been selected`);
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
