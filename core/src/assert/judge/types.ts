import { z } from 'zod';
import { thresholdSchema } from '../../load/metadata/types.ts';
import { baseAssertSchema } from '../base.ts';

export const judgeRuleSchema = z
	.strictObject({
		threshold: thresholdSchema.optional(),
		examples: z.array(z.string()).optional()
	})
	.describe('Score cutoff and examples for one side of a model decision.');

export const judgeAssertSchema = baseAssertSchema
	.extend({
		check: z.literal('judge').default('judge'),
		clear: judgeRuleSchema.optional(),
		flag: judgeRuleSchema.optional()
	})
	.describe('Evaluate the description with a model when check is omitted or judge.');

/** A model decision with optional thresholds and examples. */
export type JudgeAssert = z.infer<typeof judgeAssertSchema>;
