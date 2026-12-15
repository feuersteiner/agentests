import { z } from 'zod';

export const problemSchema = z
	.object({
		file: z.string(),
		line: z.number(),
		column: z.number(),
		reason: z.string()
	})
	.describe('A validation message at a specific file, line and column.');

/** A validation message at a specific file, line and column. */
export type Problem = z.infer<typeof problemSchema>;
