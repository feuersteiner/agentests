import { z } from 'zod';
import { TextSchema } from '../types.ts';
import type { AgentTestParam } from '../types.ts';

/** A model endpoint and the environment variable holding its key, never the key itself. */
const ModelSchema = z.strictObject({
	url: z.url(),
	model: TextSchema,
	apiKeyEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Expected an environment variable name')
});

/** The config's `decision` section: the model behind the decide engine. */
const DecisionConfigSchema = ModelSchema.extend({ api: z.enum(['openai', 'jev']) });
export type AgentTestDecisionConfig = z.infer<typeof DecisionConfigSchema>;

/** The config sections the engines need: the decision model. */
export const EnginesConfigSchema = z.strictObject({ decision: DecisionConfigSchema });
export type AgentTestEnginesConfig = z.infer<typeof EnginesConfigSchema>;

/** Environment variables by name, such as the environment the CLI passes; the model engines read their API keys from it. */
export type AgentTestEnv = Record<string, string | undefined>;

/** Glob returns 0 or 1, AI returns a score in [0, 1], grep returns an occurrence count, count returns how many of a unit the input holds, and word how many times a word appears whole. */
export type AgentTestEngine = (input: string, criteria: AgentTestParam) => Promise<number>;

/** The tokens one model call used, as its provider reports them; a count it does not report is undefined. */
export interface AgentTestUsage {
	inputTokens: number | undefined;
	outputTokens: number | undefined;
}

/** Receives the usage of each model call the decide engine makes, once the call answers. */
export type AgentTestUsageListener = (usage: AgentTestUsage) => void;

/** The glob, grep, count, word, and decide engines built by `createEngines`. */
export interface AgentTestEngines {
	glob: AgentTestEngine;
	grep: AgentTestEngine;
	count: AgentTestEngine;
	word: AgentTestEngine;
	decide: AgentTestEngine;
}
