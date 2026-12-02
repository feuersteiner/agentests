import { z } from 'zod';

/** Lowercase kebab-case identifier. */
export const IdSchema = z
	.string()
	.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Expected a lowercase kebab-case id');

/** Text with at least one non-whitespace character. */
export const TextSchema = z
	.string()
	.refine((value) => value.trim().length > 0, 'Must not be blank');

/** One param or a nonempty list; each engine defines how a list combines. */
export const AgentTestParamSchema = z.union([TextSchema, z.array(TextSchema).min(1)], {
	error: 'Expected text or a nonempty list of text'
});
export type AgentTestParam = z.infer<typeof AgentTestParamSchema>;

const BOUND = `Expected a whole number from 0 to ${Number.MAX_SAFE_INTEGER}`;

/** One bound on a count: a whole number from 0 to the largest safe integer, 9007199254740991. */
const BoundSchema = z.int({ error: BOUND }).min(0, { error: BOUND });

/** The bound keys of a count: at least `min`, at most `max`, or `exactly`. */
export const boundFields = {
	min: BoundSchema.optional(),
	max: BoundSchema.optional(),
	exactly: BoundSchema.optional()
};

/** What a number counted in a source must keep: at least `min`, at most `max`, or `exactly`. */
export interface AgentTestBounds {
	min?: number | undefined;
	max?: number | undefined;
	exactly?: number | undefined;
}

/** Adds a problem when no bound is given, when `exactly` comes with `min` or `max`, or when `min` exceeds `max`. */
export const checkBounds = (
	{ min, max, exactly }: AgentTestBounds,
	context: z.RefinementCtx
): void => {
	if (min === undefined && max === undefined && exactly === undefined)
		context.addIssue({ code: 'custom', message: 'Requires min, max, or exactly' });
	else if (exactly !== undefined && (min !== undefined || max !== undefined))
		context.addIssue({
			code: 'custom',
			message: 'Must not be combined with min or max',
			path: ['exactly']
		});
	else if (min !== undefined && max !== undefined && min > max)
		context.addIssue({ code: 'custom', message: `Must not exceed max (${max})`, path: ['min'] });
};

/** Bounds on one count: at least one of `min`, `max`, and `exactly`, with `exactly` alone and `min` not above `max`. */
export const BoundsSchema = z.strictObject(boundFields).superRefine(checkBounds);

/** Receives each progress line the orchestrators and `Agentests` give as they work, such as `src/a.ts has been selected`; without one, the library prints nothing. */
export type AgentTestLogListener = (line: string) => void;
