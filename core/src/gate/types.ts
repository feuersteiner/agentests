import { z } from 'zod';
import { IdSchema } from '../types.ts';
import type { AgentTestFinding } from '../assert/types.ts';

const IDS = 'Expected a nonempty list of assertion ids';

const CONDITIONS = 'Expected a nonempty list of conditions';

/** One assertion id, or a nonempty list of ids meaning all of them. */
const IdsSchema = z.union([IdSchema, z.array(IdSchema).min(1, IDS)], {
	error: 'Expected an assertion id or a nonempty list of assertion ids'
});

const COUNT_VALUE = 'Expected a whole number of at least 1';

/** How many assertions, at least, a `count` asks for. */
const CountValueSchema = z.int({ error: COUNT_VALUE }).min(1, { error: COUNT_VALUE });

/** At least `fail` assertions fail and at least `warn` warn (or fail); both, when both are given. */
const CountSchema = z
	.strictObject({
		fail: CountValueSchema.optional(),
		warn: CountValueSchema.optional()
	})
	.refine((count) => count.fail !== undefined || count.warn !== undefined, 'Requires fail or warn');

/** At least how many assertions fail, and at least how many warn or fail. */
export interface AgentTestGateCount {
	fail?: number | undefined;
	warn?: number | undefined;
}

/**
 * One gate condition, judged on one source's assertion outcomes; every key present must hold.
 * `fail`: each assertion named fails. `warn`: each assertion named warns or fails, since a failure
 * is past the warning. `count`: at least so many assertions fail, and at least so many warn or
 * fail. `and`: every condition holds. `or`: at least one does.
 */
export interface AgentTestGateCondition {
	fail?: string | string[] | undefined;
	warn?: string | string[] | undefined;
	count?: AgentTestGateCount | undefined;
	and?: AgentTestGateCondition[] | undefined;
	or?: AgentTestGateCondition[] | undefined;
}

/** A condition: a map of at least one of `fail`, `warn`, `count`, `and`, `or`; `and` and `or` take a nonempty list of conditions. */
const ConditionSchema: z.ZodType<AgentTestGateCondition> = z.lazy(() =>
	z
		.strictObject({
			fail: IdsSchema.optional(),
			warn: IdsSchema.optional(),
			count: CountSchema.optional(),
			and: z.array(ConditionSchema, CONDITIONS).min(1, CONDITIONS).optional(),
			or: z.array(ConditionSchema, CONDITIONS).min(1, CONDITIONS).optional()
		})
		.refine(
			(condition) => Object.values(condition).some((value) => value !== undefined),
			'Requires one of: fail, warn, count, and, or'
		)
);

/**
 * When a Test fails: a nonempty list of conditions, judged on each source the Test inspects, one
 * true condition being enough. The Test fails when the gate holds for at least one source. A Test
 * without a gate fails on one failing assertion, as the gate `[{ count: { fail: 1 } }]` would.
 */
export const GateSchema = z.array(ConditionSchema, CONDITIONS).min(1, CONDITIONS);
export type AgentTestGate = z.infer<typeof GateSchema>;

/** One Test's verdict from the gate: whether it failed, and its findings with each outcome settled by the gate. */
export interface AgentTestGateResult {
	failed: boolean;
	findings: AgentTestFinding[];
}
