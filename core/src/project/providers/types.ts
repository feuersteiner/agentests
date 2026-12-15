import { Judgy } from 'judgy';
import type { BoolAnswer, BoolQuestion, InputContext, ProviderConfig, Refusal } from 'judgy/types';
import { z } from 'zod';

type Factories = typeof Judgy;
type FactoryName = {
	[K in keyof Factories]: Factories[K] extends (...args: never[]) => Judgy ? K : never;
}[keyof Factories];

const factories = Object.entries(Judgy)
	.filter(([, value]) => typeof value === 'function')
	.map(([name]) => name as FactoryName);
export const providerNameSchema = z.enum(factories).describe('A Judgy provider factory.');

const endpoint = z.object({
	url: z.string(),
	headers: z.record(z.string(), z.string()).optional()
}) satisfies z.ZodType<Pick<ProviderConfig, 'url' | 'headers'>>;

export const modelConfigSchema = endpoint
	.partial({ url: true })
	.extend({
		provider: providerNameSchema,
		name: z.string().optional(),
		apiKeyEnv: z.string().optional(),
		accountIdEnv: z.string().optional()
	})
	.describe('Provider settings and names of credential environment variables.');
export const modelSchema = modelConfigSchema
	.required({ name: true, apiKeyEnv: true })
	.describe('A model with the name and credential variable resolved.');
export const usageSchema = z
	.object({
		calls: z.number(),
		tokens: z.number(),
		durationMs: z.number()
	})
	.describe('Model calls, reported tokens and elapsed time for one invocation.');

/** The name of a Judgy factory accepted in model configuration. */
export type ProviderName = z.infer<typeof providerNameSchema>;
/** Provider settings and names of credential environment variables. */
export type ModelConfig = z.infer<typeof modelConfigSchema>;
/** A model with the name and credential variable resolved. */
export type Model = z.infer<typeof modelSchema>;
/** Model calls, reported tokens and elapsed time for one invocation. */
export type Usage = z.infer<typeof usageSchema>;
/** A yes or no question for Judgy. */
export type Question = BoolQuestion;
/** A Judgy decision or a refusal. */
export type Answer = BoolAnswer | Refusal;
/** Submit a batch of questions keyed by ID for one input. */
export type Ask = (
	model: Model | undefined,
	input: InputContext,
	questions: Record<string, Question>
) => Promise<Record<string, Answer>>;
/** A batch function and its accumulated usage. */
export interface Provider {
	ask: Ask;
	usage: Usage;
}
