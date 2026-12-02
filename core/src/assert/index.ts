import { CountOrchestrator } from '../count/index.ts';
import type { AgentTestEngines } from '../engines/types.ts';
import { toLines } from '../sources/index.ts';
import type { Source } from '../sources/index.ts';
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

/**
 * What an assertion judges in a source, each input on its own: with `each: file`, the whole
 * content, once; with `each: line`, each line holding a non-whitespace character, without its line
 * ending, so blank and whitespace-only lines and an empty source give no input and clear.
 */
const toInputs = (source: Source, { each }: AgentTestAssertion): string[] =>
	each === 'file'
		? [source.open()]
		: toLines(source.open()).filter((line) => line.trim().length > 0);

/** Judges the sources a Test inspects. */
export class AssertOrchestrator {
	private readonly count: CountOrchestrator;

	constructor(private readonly engines: AgentTestEngines) {
		this.count = new CountOrchestrator(engines);
	}

	/** One finding for every source and assertion of the Test's assert that fails or warns under the Test's thresholds, ordered by source, then assertion. */
	public readonly run = async (
		assert: AgentTestAssert,
		thresholds: AgentTestThresholds,
		sources: Source[]
	): Promise<AgentTestFinding[]> => {
		console.log(`Asserting ${sources.length} source(s) against ${assert.length} assertion(s)`);
		const pairs = sources.flatMap((source) => assert.map((assertion) => ({ source, assertion })));
		const outcomes = await Promise.all(
			pairs.map(({ source, assertion }) => this.judge(source, assertion, thresholds))
		);
		const findings = pairs.flatMap(({ source, assertion }, index) => {
			const outcome = outcomes[index];
			return outcome ? [{ source, assertion, outcome }] : [];
		});
		const failed = new Set(
			findings.filter(({ outcome }) => outcome === 'fail').map(({ source }) => source)
		);
		const warned = new Set(
			findings.map(({ source }) => source).filter((source) => !failed.has(source))
		);
		console.log(
			`${failed.size} of ${sources.length} source(s) failed, ${warned.size} more only warned`
		);
		return findings;
	};

	/**
	 * The source's outcome on the assertion: the worst outcome among the inputs it judges, so one
	 * failing input fails the source and, failing none, one warning input warns it. Every input
	 * starts at once. A failure or warning is logged.
	 */
	private readonly judge = async (
		source: Source,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<AgentTestFindingOutcome | undefined> => {
		const outcomes = await Promise.all(
			toInputs(source, assertion).map((input) => this.judgeInput(input, assertion, thresholds))
		);
		const outcome = outcomes.includes('fail')
			? 'fail'
			: outcomes.includes('warn')
				? 'warn'
				: undefined;
		if (outcome === 'fail') console.log(`${source.path} has failed ${assertion.id}`);
		if (outcome === 'warn') console.log(`${source.path} has warned on ${assertion.id}`);
		return outcome;
	};

	/**
	 * One input's outcome: with a `count`, the count alone, which fails an input breaking a bound and
	 * clears one keeping them all, whatever the thresholds, with no model call; else grep first, then
	 * the decide score on the description, through its failure score; an input grep clears never
	 * reaches the model.
	 */
	private readonly judgeInput = async (
		input: string,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<AgentTestFindingOutcome | undefined> => {
		if (assertion.count !== undefined)
			return (await this.count.run(assertion.count, input)) ? undefined : 'fail';
		if (!(await this.failsGrep(input, assertion))) return undefined;
		return toOutcome(await this.decideScore(input, assertion), thresholds);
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
