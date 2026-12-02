import { z } from 'zod';
import { AgentTestParamSchema, IdSchema, TextSchema } from '../types.ts';
import { CountSchema } from '../count/types.ts';
import type { Source } from '../sources/index.ts';
import type { AgentTestDefinition } from '../loader/types.ts';

/**
 * What one assertion judges in each source: `line`, the default, judges each line that holds a
 * non-whitespace character on its own; `file` judges the whole content, as one input.
 */
const EachSchema = z.enum(['line', 'file'], { error: 'Expected line or file' }).default('line');

/**
 * One assertion: `description` is the statement each source must satisfy, judged by the decide
 * engine; an optional grep runs first and clears what it does not match; an optional `count`
 * judges instead of both, with no model: an input breaking one of its bounds fails, and one keeping
 * them all clears (the loader rejects a `grep` beside it, and `count.lines` with `each: line`);
 * `each` says whether they judge each line, the default, or the whole file; an optional `assumes`
 * states what must stay true for the assertion to be viable, carried as data that nothing judges.
 */
const AssertionSchema = z.strictObject({
	id: IdSchema,
	description: TextSchema,
	error: TextSchema,
	grep: AgentTestParamSchema.optional(),
	count: CountSchema.optional(),
	each: EachSchema,
	assumes: TextSchema.optional()
});
export type AgentTestAssertion = z.infer<typeof AssertionSchema>;

/** The assertions that judge each source a Test inspects; at least one is required. */
export const AssertSchema = z.array(AssertionSchema).min(1);
export type AgentTestAssert = z.infer<typeof AssertSchema>;

const THRESHOLD_RANGE = 'Expected a number from 0 to 1';

/** One threshold on the failure score, from 0 to 1 inclusive. */
const ThresholdSchema = z
	.number({ error: THRESHOLD_RANGE })
	.min(0, { error: THRESHOLD_RANGE })
	.max(1, { error: THRESHOLD_RANGE });

/**
 * When an assertion fails or warns. The failure score is one minus the decide score, which is how
 * likely the source satisfies the `description`. A failure score at or above `fail` fails; at or
 * above `warn` and below `fail`, warns; below `warn`, clears. The assert orchestrator compares in
 * billionths, exactly for values with up to nine decimals. Each threshold defaults on its own,
 * `warn` to 0.25 and `fail` to 0.75, and a missing `thresholds` takes both; the loader rejects a
 * `warn` above `fail`.
 */
export const ThresholdsSchema = z
	.strictObject({
		warn: ThresholdSchema.default(0.25),
		fail: ThresholdSchema.default(0.75)
	})
	.prefault({});
export type AgentTestThresholds = z.infer<typeof ThresholdsSchema>;

/** What a source gets on an assertion it does not clear: a failure, or only a warning. */
export type AgentTestFindingOutcome = 'fail' | 'warn';

/**
 * One line an `each: line` assertion fails or warns on: its number, from 1, blank lines counted;
 * `quote`, its text as the source holds it, without its line ending; its own outcome; and, from a
 * `count`, each bound it breaks, such as `130 chars, max 120`, joined by `; `.
 */
export interface AgentTestFindingLine {
	line: number;
	quote: string;
	outcome: AgentTestFindingOutcome;
	detail?: string;
}

/**
 * One assertion that one source fails or warns on, with its outcome, the worst of its lines with
 * `each: line`. `lines`: with `each: line`, each line that fails or warns, in order; with
 * `each: file`, none. `detail`: with `each: file` and a `count`, each bound the source breaks, such
 * as `412 lines, max 200`, joined by `; `.
 */
export interface AgentTestFinding {
	source: Source;
	assertion: AgentTestAssertion;
	outcome: AgentTestFindingOutcome;
	lines: AgentTestFindingLine[];
	detail?: string;
}

/** One Test's outcome in a run: the Test, whether it failed (when its gate holds for a source; with no gate, one failing finding fails it and warnings alone do not), and its findings, settled by the gate, warnings included. */
export interface AgentTestResult {
	test: AgentTestDefinition;
	failed: boolean;
	findings: AgentTestFinding[];
}
