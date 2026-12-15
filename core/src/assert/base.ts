import { z } from 'zod';

export const baseAssertSchema = z
	.strictObject({
		id: z.string(),
		description: z.string(),
		message: z.string().optional(),
		assumes: z.string().optional()
	})
	.describe('Identity and explanation shared by all assertions.');

/** Fields shared by model, count and directory assertions. */
export type BaseAssert = z.infer<typeof baseAssertSchema>;
