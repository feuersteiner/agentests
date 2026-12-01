import type { AgentTestEngines } from '../engines/types.ts';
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

/** Judges the sources a Test inspects. */
export class AssertOrchestrator {
	constructor(private readonly engines: AgentTestEngines) {}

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

	/** The source's outcome on the assertion: grep first, then the decide score on the description, through its failure score; a source grep clears never reaches the model. A failure or warning is logged. */
	private readonly judge = async (
		source: Source,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<AgentTestFindingOutcome | undefined> => {
		if (!(await this.failsGrep(source, assertion))) return undefined;
		const outcome = toOutcome(await this.decideScore(source, assertion), thresholds);
		if (outcome === 'fail') console.log(`${source.path} has failed ${assertion.id}`);
		if (outcome === 'warn') console.log(`${source.path} has warned on ${assertion.id}`);
		return outcome;
	};

	/** Fails when the assertion has no grep or the content matches it at least once. */
	private readonly failsGrep = async (
		source: Source,
		{ grep }: AgentTestAssertion
	): Promise<boolean> => {
		if (grep === undefined) return true;
		return (await this.engines.grep(source.open(), grep)) > 0;
	};

	/** The decide score: how likely the content satisfies the assertion's description. */
	private readonly decideScore = async (
		source: Source,
		{ description }: AgentTestAssertion
	): Promise<number> => this.engines.decide(source.open(), description);
}
