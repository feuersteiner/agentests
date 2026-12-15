import { z } from 'zod';

const globs = z.union([z.string(), z.array(z.string())]);
export const selectorSchema = z
	.object({
		id: z.string(),
		from: globs.optional(),
		ignore: globs.optional(),
		matches: z.string().optional(),
		is: z.string().optional()
	})
	.describe('A named set of conditions that must all match one source.');

/** A named set of conditions that must all match one source. */
export type Selector = z.infer<typeof selectorSchema>;
