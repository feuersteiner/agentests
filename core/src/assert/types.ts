import { z } from 'zod';
import { countAssertSchema, patternAssertSchema } from './count/types.ts';
import { judgeAssertSchema } from './judge/types.ts';
import { structureAssertSchema } from './structure/types.ts';

// A regex has no fixed discriminator value.
const named = z.discriminatedUnion('check', [
	judgeAssertSchema,
	countAssertSchema,
	structureAssertSchema
]);
export const assertionSchema = named
	.or(patternAssertSchema)
	.refine(
		(assertion) => assertion.check === 'judge' || assertion.clear || assertion.flag,
		'A local check requires clear or flag.'
	)
	.describe('A judge, count or directory assertion selected by check.');

/** A parsed assertion. An omitted YAML check becomes `judge`. */
export type Assertion = z.infer<typeof assertionSchema>;
