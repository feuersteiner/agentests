import { z } from 'zod';
import { baseAssertSchema } from '../base.ts';

const patterns = z.array(z.string()).optional();
export const structureRulesSchema = z
	.strictObject({
		includes: patterns,
		excludes: patterns,
		only: patterns
	})
	.refine((rules) => Object.keys(rules).length > 0, 'Specify at least one directory rule.')
	.describe('Required, excluded or exclusively allowed directory entries.');
export const structureAssertSchema = baseAssertSchema
	.extend({
		check: z.literal('structure'),
		clear: structureRulesSchema.optional(),
		flag: structureRulesSchema.optional()
	})
	.refine(({ clear, flag }) => Boolean(clear) !== Boolean(flag), 'Choose either clear or flag.')
	.describe('Check the contents of a directory.');

/** Conditions on relative paths inside a directory. */
export type StructureRules = z.infer<typeof structureRulesSchema>;
/** A local directory check with one clear or flag rule. */
export type StructureAssert = z.infer<typeof structureAssertSchema>;
