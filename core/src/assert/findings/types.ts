import { z } from 'zod';
import { thresholdsSchema } from '../../load/metadata/types.ts';
import { boundsSchema } from '../count/types.ts';

export const outcomeSchema = z
	.enum(['clear', 'warn', 'flag'])
	.describe('The decision reached by a completed evaluation.');
export const resultSchema = z
	.discriminatedUnion('status', [
		z.object({ status: z.literal('complete'), outcome: outcomeSchema }),
		z.object({ status: z.literal('incomplete'), outcome: z.never().optional() })
	])
	.describe('Only completed evaluations have an outcome.');
export const evidenceSchema = z
	.object({
		line: z.number().optional(),
		offset: z.number().optional(),
		quote: z.string(),
		score: z.number().optional()
	})
	.describe('A supporting excerpt with optional source position and score.');
export const executionErrorSchema = z
	.object({
		source: z.string(),
		reason: z.string(),
		assertion: z.string().optional(),
		selector: z.string().optional(),
		line: z.number().optional(),
		offset: z.number().optional()
	})
	.describe('Where an evaluation stopped and why.');
export const findingSchema = resultSchema
	.and(
		z.object({
			id: z.string(),
			message: z.string().optional(),
			check: z.string().optional(),
			description: z.string().optional(),
			score: z.number().optional(),
			thresholds: thresholdsSchema.optional(),
			evidence: z.array(evidenceSchema).optional(),
			actual: z.number().optional(),
			clear: boundsSchema.optional(),
			flag: boundsSchema.optional(),
			matches: z.array(evidenceSchema).optional(),
			missing: z.array(z.string()).optional(),
			matched: z.array(z.string()).optional(),
			excluded: z.array(z.string()).optional(),
			unexpected: z.array(z.string()).optional()
		})
	)
	.describe('One assertion result, including any evidence collected before an error.');
export const evaluationSchema = z
	.object({
		findings: z.array(findingSchema),
		errors: z.array(executionErrorSchema)
	})
	.describe('Findings and execution errors for one source.');

/** Whether evaluation finished for an assertion or gate. */
export type ExecutionStatus = z.infer<typeof resultSchema>['status'];
/** A completed decision of clear, warn or flag. */
export type Outcome = z.infer<typeof outcomeSchema>;
/** A supporting excerpt with optional source position and score. */
export type Evidence = z.infer<typeof evidenceSchema>;
/** Where an evaluation stopped and why. */
export type ExecutionError = z.infer<typeof executionErrorSchema>;
/** One assertion result, including any evidence collected before an error. */
export type Finding = z.infer<typeof findingSchema>;
/** Findings and execution errors for one source. */
export type Evaluation = z.infer<typeof evaluationSchema>;
