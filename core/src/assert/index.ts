import type { AgentTestEngines } from '../engines/types.ts';
import type { Source } from '../sources/index.ts';
import type {
	AgentTestAssert,
	AgentTestAssertion,
	AgentTestFinding,
	AgentTestFindingOutcome,
	AgentTestThresholds
} from './types.ts';

/** The outcome of a failure score: `fail` at or above `fail`, `warn` at or above `warn` and below `fail`, undefined (clear) below `warn`. */
const toOutcome = (
	score: number,
	{ warn, fail }: AgentTestThresholds
): AgentTestFindingOutcome | undefined => {
	if (score >= fail) return 'fail';
	if (score >= warn) return 'warn';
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

	/** The source's outcome on the assertion: grep first, then the decide score on the description as a failure score; a source grep clears never reaches the model. A failure or warning is logged. */
	private readonly judge = async (
		source: Source,
		assertion: AgentTestAssertion,
		thresholds: AgentTestThresholds
	): Promise<AgentTestFindingOutcome | undefined> => {
		if (!(await this.failsGrep(source, assertion))) return undefined;
		const outcome = toOutcome(await this.failureScore(source, assertion), thresholds);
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

	/** One minus the decide score, which is how likely the content satisfies the assertion's description. */
	private readonly failureScore = async (
		source: Source,
		{ description }: AgentTestAssertion
	): Promise<number> => 1 - (await this.engines.decide(source.open(), description));
}
