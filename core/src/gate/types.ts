import { z } from 'zod';
import { resultSchema } from '../assert/findings/types.ts';

const operators = z.union([
	z.strictObject({
		get any(): z.ZodArray<typeof conditionSchema> {
			return conditions;
		}
	}),
	z.strictObject({
		get all(): z.ZodArray<typeof conditionSchema> {
			return conditions;
		}
	}),
	z.strictObject({
		atLeast: z.int().positive(),
		get of(): z.ZodArray<typeof conditionSchema> {
			return conditions;
		}
	})
]);
const conditionSchema = z.union([z.string(), operators]);
const conditions = z.array(conditionSchema).min(1);
/** A nested any, all or atLeast expression over assertion IDs. */
export type Gate = z.infer<typeof operators>;
export type GateSchema = z.ZodType<Gate, Gate>;
export const gateSchema: GateSchema = operators.describe('A nested gate over assertion IDs.');

const reference = resultSchema.and(z.object({ id: z.string() }));
export const gateResultSchema = resultSchema
	.and(
		z.object({
			conditions: z.array(reference),
			expression: gateSchema.optional()
		})
	)
	.refine(
		({ status, conditions }) =>
			status === 'incomplete' || conditions.every((condition) => condition.status === 'complete'),
		'A gate with an incomplete reference cannot have an outcome.'
	)
	.describe('Gate decision and the assertion results that determine it.');

/** An assertion ID or another gate expression. */
export type Condition = z.infer<typeof conditionSchema>;
/** A gate result with the referenced assertion results. */
export type GateResult = z.infer<typeof gateResultSchema>;
