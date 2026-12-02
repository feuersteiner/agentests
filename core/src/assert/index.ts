import { CountOrchestrator } from '../count/index.ts';
import type { AgentTestEngines } from '../engines/types.ts';
import { toLines } from '../sources/index.ts';
import type { Source } from '../sources/index.ts';
import type { AgentTestLogListener } from '../types.ts';
import type {
	AgentTestAssert,
	AgentTestAssertion,
	AgentTestFinding,
	AgentTestFindingOutcome,
	AgentTestThresholds
} from './types.ts';

/** Scores and thresholds compare in billionths: 1 is this many units. */
const UNITS = 1e9;

/**
 * A score or threshold as a whole number of billionths, rounded to the nearest, so the comparison
 * is exact for every value with up to nine decimals, such as a model's two-decimal probability or a
 * threshold written in `test.yaml`; a value with more decimals counts as its nearest billionth.
 * One minus a float would miss its threshold instead: 1 - 0.8 falls just below 0.2.
 */
const toUnits = (value: number): number => Math.round(value * UNITS);

/** The outcome of a decide score, through its failure score, one minus it: `fail` at or above `fail`, `warn` at or above `warn` and below `fail`, undefined (clear) below `warn`; compared in billionths. */
const toOutcome = (
	decide: number,
	{ warn, fail }: AgentTestThresholds
): AgentTestFindingOutcome | undefined => {
	const failure = UNITS - toUnits(decide);
	if (failure >= toUnits(fail)) return 'fail';
	if (failure >= toUnits(warn)) return 'warn';
	return undefined;
};

/** One input an assertion judges: its text and, for a line, its number from 1. */
interface Input {
	text: string;
	line?: number;
}

/** One input's outcome and, from a `count`, each bound it breaks, joined by `; `. */
interface Verdict {
	outcome: AgentTestFindingOutcome;
	detail?: string;
}

/** A source's outcome on an assertion and what its finding carries besides. */
type Judgment = Omit<AgentTestFinding, 'source' | 'assertion'>;

/**
 * What an assertion judges in a source, each input on its own: with `each: file`, the whole
 * content, once; with `each: line`, each line holding a non-whitespace character, without its line
 * ending, with its number among all the lines, blank ones counted, so blank and whitespace-only
 * lines and an empty source give no input and clear.
 */
const toInputs = (source: Source, { each }: AgentTestAssertion): Input[] =>
	each === 'file'
		? [{ text: source.open() }]
		: toLines(source.open()).flatMap((text, index) =>
				text.trim().length > 0 ? [{ text, line: index + 1 }] : []
			);

/** Judges the sources a Test inspects, giving `onLog` its progress lines. */
export class AssertOrchestrator {
	private readonly count: CountOrchestrator;

	constructor(
		private readonly engines: AgentTestEngines,
		private readonly onLog: AgentTestLogListener = () => undefined
	) {
		this.count = new CountOrchestrator(engines);
	}

	/** One finding for every source and assertion of the Test's assert that fails or warns under the Test's thresholds, with the lines that do so under `each: line` and the bounds a `count` breaks, ordered by source, then assertion. */
	public readonly run = async (
		assert: AgentTestAssert,
		thresholds: AgentTestThresholds,
		sources: Source[]
	): Promise<AgentTestFinding[]> => {
		this.onLog(`Asserting ${sources.length} source(s) against ${assert.length} assertion(s)`);
		const pairs = sources.flatMap((source) => assert.map((assertion) => ({ source, assertion })));
		const judgments = await Promise.all(
			pairs.map(({ source, assertion }) => this.judge(source, assertion, thresholds))
		);
		const findings = pairs.flatMap(({ source, assertion }, index): AgentTestFinding[] => {
			const judgment = judgments[index];
			return judgment ? [{ source, assertion, ...judgment }] : [];
		});
		const failed = new Set(
			findings.filter(({ outcome }) => outcome === 'fail').map(({ source }) => source)
		);
		const warned = new Set(
			findings.map(({ source }) => source).filter((source) => !failed.has(source))
		);
		this.onLog(
			`${failed.size} of ${sources.length} source(s) failed, ${warned.size} more only warned`
		);
		return findings;
	};

	/**
	 * The source's judgment on the assertion, or undefined when it clears: the worst outcome among
	 * the inputs it judges, so one failing input fails the source and, failing none, one warning
	 * input warns it; with `each: line`, each line that fails or warns, with its own outcome and
	 * detail; with `each: file`, the detail of its one input. Every input starts at once. A failure
	 * or warning is logged.
	 */
	private readonly judge = async (
		source: Source,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<Judgment | undefined> => {
		const inputs = toInputs(source, assertion);
		const verdicts = await Promise.all(
			inputs.map(({ text }) => this.judgeInput(text, assertion, thresholds))
		);
		const outcomes = verdicts.map((verdict) => verdict?.outcome);
		const outcome = outcomes.includes('fail')
			? 'fail'
			: outcomes.includes('warn')
				? 'warn'
				: undefined;
		if (outcome === 'fail') this.onLog(`${source.path} has failed ${assertion.id}`);
		if (outcome === 'warn') this.onLog(`${source.path} has warned on ${assertion.id}`);
		if (outcome === undefined) return undefined;
		const lines = inputs.flatMap(({ text, line }, index) => {
			const verdict = verdicts[index];
			return verdict && line !== undefined ? [{ line, quote: text, ...verdict }] : [];
		});
		const detail = assertion.each === 'file' ? verdicts[0]?.detail : undefined;
		return { outcome, lines, ...(detail === undefined ? {} : { detail }) };
	};

	/**
	 * One input's verdict, or undefined when it clears: with a `count`, the count alone, which fails
	 * an input breaking a bound, with each bound it breaks as the detail, and clears one keeping them
	 * all, whatever the thresholds, with no model call; else grep first, then the decide score on the
	 * description, through its failure score; an input grep clears never reaches the model.
	 */
	private readonly judgeInput = async (
		input: string,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<Verdict | undefined> => {
		if (assertion.count !== undefined) {
			const breaches = await this.count.breaks(assertion.count, input);
			return breaches.length ? { outcome: 'fail', detail: breaches.join('; ') } : undefined;
		}
		if (!(await this.failsGrep(input, assertion))) return undefined;
		const outcome = toOutcome(await this.decideScore(input, assertion), thresholds);
		return outcome && { outcome };
	};

	/** Fails when the assertion has no grep or the input matches it at least once. */
	private readonly failsGrep = async (
		input: string,
		{ grep }: AgentTestAssertion
	): Promise<boolean> => {
		if (grep === undefined) return true;
		return (await this.engines.grep(input, grep)) > 0;
	};

	/** The decide score: how likely the input satisfies the assertion's description. */
	private readonly decideScore = async (
		input: string,
		{ description }: AgentTestAssertion
	): Promise<number> => this.engines.decide(input, description);
}
