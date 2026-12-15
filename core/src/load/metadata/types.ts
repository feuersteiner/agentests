import { z } from 'zod';

export const thresholdSchema = z.number().min(0).max(1);
export const thresholdsSchema = z
	.object({ clear: thresholdSchema, flag: thresholdSchema })
	.describe('Inclusive clear and flag score cutoffs for model assertions.');

/** Inclusive clear and flag score cutoffs for model assertions. */
export type Thresholds = z.infer<typeof thresholdsSchema>;
