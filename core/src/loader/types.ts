import { z } from 'zod';
import { IdSchema, TextSchema } from '../types.ts';
import { EnginesConfigSchema } from '../engines/types.ts';
import { SelectSchema } from '../select/types.ts';
import { AssertSchema, ThresholdsSchema } from '../assert/types.ts';
import { OutcomeSchema } from '../eval/types.ts';
import { GateSchema } from '../gate/types.ts';
import type { AgentTestEvalDefinition } from '../eval/types.ts';

/** The newest test.yaml format version this package validates, the one place it is written: the schema below takes it, and `validateTest` rejects any other before the schema runs. */
export const LATEST_VERSION = 1;

/** test.yaml at `version: 1`; `thresholds` and each of its fields take their defaults when missing, and the other optional fields, `assumes`, `gate`, and `select`, have no implicit defaults; `assumes` states what must stay true for the Test to be viable, carried as data that nothing judges. */
export const AgentTestSchema = z.strictObject({
	version: z.literal(LATEST_VERSION),
	id: IdSchema,
	title: TextSchema,
	description: TextSchema,
	assumes: TextSchema.optional(),
	thresholds: ThresholdsSchema,
	gate: GateSchema.optional(),
	select: SelectSchema.optional(),
	assert: AssertSchema
});
export type AgentTestDefinition = z.infer<typeof AgentTestSchema>;

/** One Test folder's test.yaml path, with either the loaded Test or the problems that stopped it from loading. */
export interface AgentTestFile {
	path: string;
	test?: AgentTestDefinition;
	error?: string;
}

/** eval.yaml: the one outcome expected when the Test runs with the eval folder as the root. */
export const AgentTestEvalSchema = z.strictObject({ expect: OutcomeSchema });
export type AgentTestEval = z.infer<typeof AgentTestEvalSchema>;

/** One eval folder's eval.yaml path, with either the loaded eval or the problems that stopped it from loading. */
export interface AgentTestEvalFile {
	path: string;
	eval?: AgentTestEvalDefinition;
	error?: string;
}

/** agentests.config.yaml; the decision model is required even for Tests using only regexes. */
export const AgentTestConfigSchema = z.strictObject({
	ignore: z.array(TextSchema).default(['**/.git', '**/.agents', '**/node_modules']),
	...EnginesConfigSchema.shape
});
export type AgentTestConfig = z.infer<typeof AgentTestConfigSchema>;
