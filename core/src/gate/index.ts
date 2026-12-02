import type { AgentTestFinding, AgentTestFindingOutcome } from '../assert/types.ts';
import type { Source } from '../sources/index.ts';
import type { AgentTestLogListener } from '../types.ts';
import type {
	AgentTestGate,
	AgentTestGateCondition,
	AgentTestGateCount,
	AgentTestGateResult
} from './types.ts';

/** The gate of a Test without one: one failing assertion fails the source. */
const DEFAULT_GATE: AgentTestGate = [{ count: { fail: 1 } }];

/** One source's outcome on each assertion it fails or warns on, by assertion id; an assertion it clears is absent. */
type Outcomes = Map<string, AgentTestFindingOutcome>;

/** One id or a list, as a list. */
const toIds = (ids: string | string[]): string[] => (typeof ids === 'string' ? [ids] : ids);

/** Whether the outcome reaches `fail`, or `warn`, which a failure is past. */
const reaches = (outcome: AgentTestFindingOutcome | undefined, level: 'fail' | 'warn'): boolean =>
	level === 'fail' ? outcome === 'fail' : outcome !== undefined;

/** Whether every id given reaches the level; true when none is given. */
const allReach = (
	outcomes: Outcomes,
	ids: string | string[] | undefined,
	level: 'fail' | 'warn'
): boolean => ids === undefined || toIds(ids).every((id) => reaches(outcomes.get(id), level));

/** Whether at least the given number of assertions reach each level; true when none is given. */
const countHolds = (outcomes: Outcomes, count: AgentTestGateCount | undefined): boolean => {
	if (count === undefined) return true;
	const values = [...outcomes.values()];
	const atLeast = (level: 'fail' | 'warn', needed: number | undefined): boolean =>
		needed === undefined || values.filter((outcome) => reaches(outcome, level)).length >= needed;
	return atLeast('fail', count.fail) && atLeast('warn', count.warn);
};

/** Whether every key of the condition holds on one source's outcomes. */
const holds = (condition: AgentTestGateCondition, outcomes: Outcomes): boolean =>
	allReach(outcomes, condition.fail, 'fail') &&
	allReach(outcomes, condition.warn, 'warn') &&
	countHolds(outcomes, condition.count) &&
	(condition.and ?? []).every((nested) => holds(nested, outcomes)) &&
	(condition.or === undefined || condition.or.some((nested) => holds(nested, outcomes)));

/**
 * One source's findings with their outcomes settled by the gate, so that a finding fails exactly
 * where the Test fails: on a source the gate passes, a failure becomes a warning; on a source the
 * gate fails with warnings alone, every warning becomes a failure; otherwise each finding keeps the
 * outcome its thresholds gave. A finding's lines take its settled outcome whenever it changes, and
 * otherwise keep their own.
 */
const settle = (findings: AgentTestFinding[], fails: boolean): AgentTestFinding[] => {
	if (findings.some(({ outcome }) => outcome === 'fail') === fails) return findings;
	const outcome: AgentTestFindingOutcome = fails ? 'fail' : 'warn';
	return findings.map((finding) => ({
		...finding,
		outcome,
		lines: finding.lines.map((line) => ({ ...line, outcome }))
	}));
};

/** Combines a Test's assertion outcomes into its result, giving `onLog` its progress line. */
export class GateOrchestrator {
	constructor(private readonly onLog: AgentTestLogListener = () => undefined) {}

	/** Whether the Test fails, which is when its gate, or one failing assertion without a gate, holds for at least one source, and its findings, in their order, settled by the gate. */
	public readonly run = (
		gate: AgentTestGate | undefined,
		findings: AgentTestFinding[]
	): AgentTestGateResult => {
		// A source without findings never fails: every condition the loader accepts needs one.
		const bySource = new Map<Source, AgentTestFinding[]>();
		for (const finding of findings)
			bySource.set(finding.source, [...(bySource.get(finding.source) ?? []), finding]);
		const settled = [...bySource.values()].map((own) => {
			const outcomes: Outcomes = new Map(
				own.map(({ assertion, outcome }) => [assertion.id, outcome])
			);
			const fails = (gate ?? DEFAULT_GATE).some((condition) => holds(condition, outcomes));
			return { fails, findings: settle(own, fails) };
		});
		const failing = settled.filter(({ fails }) => fails).length;
		if (gate) this.onLog(`The gate fails ${failing} of ${bySource.size} source(s) with findings`);
		return { failed: failing > 0, findings: settled.flatMap((source) => source.findings) };
	};
}
