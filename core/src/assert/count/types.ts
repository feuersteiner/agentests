import { z } from 'zod';
import { baseAssertSchema } from '../base.ts';

const bound = z.int().nonnegative().optional();
export const boundsSchema = z
	.strictObject({ min: bound, max: bound, exact: bound })
	.refine(
		({ min, max, exact }) =>
			exact === undefined
				? (min !== undefined || max !== undefined) && (min ?? 0) <= (max ?? Infinity)
				: min === undefined && max === undefined,
		'Use exact or an inclusive range.'
	)
	.describe('An exact count or inclusive lower and upper bounds.');

const count = baseAssertSchema.extend({
	clear: boundsSchema.optional(),
	flag: boundsSchema.optional()
});
export const countAssertSchema = count
	.extend({
		check: z.enum(['lines', 'words', 'chars'])
	})
	.describe('Count lines, words or characters in text.');
export const patternAssertSchema = count
	.extend({
		check: z.templateLiteral(['/', z.string().min(1), '/'])
	})
	.describe('Count matches of a slash-delimited regular expression.');

/** An exact count or inclusive range. */
export type Bounds = z.infer<typeof boundsSchema>;
/** A text count using a built-in unit or regular expression. */
export type CountAssert = z.infer<typeof countAssertSchema | typeof patternAssertSchema>;
