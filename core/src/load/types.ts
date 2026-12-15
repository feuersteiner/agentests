import { z } from 'zod';
import { assertionSchema } from '../assert/types.ts';
import { gateSchema } from '../gate/types.ts';
import { modelConfigSchema, modelSchema } from '../project/providers/types.ts';
import { targetSchema } from '../select/scope/types.ts';
import { selectorSchema } from '../select/types.ts';
import { thresholdsSchema } from './metadata/types.ts';
import { problemSchema } from './validate/types.ts';

export const configSchema = z
	.object({
		model: modelConfigSchema.optional(),
		ignore: z.array(z.string()).optional()
	})
	.describe('Project defaults and ignored paths.');
export const definitionSchema = z
	.object({
		id: z.string(),
		title: z.string(),
		description: z.string().optional(),
		target: targetSchema,
		chunk: z.literal('line').optional(),
		assumes: z.string().optional(),
		thresholds: thresholdsSchema.partial().optional(),
		model: modelConfigSchema.optional(),
		select: z.array(selectorSchema).optional(),
		assert: z.array(assertionSchema),
		gate: gateSchema.optional()
	})
	.describe('A test as authored in YAML, before defaults are applied.');
export const resolvedTestSchema = definitionSchema
	.extend({
		thresholds: thresholdsSchema,
		model: modelSchema.optional()
	})
	.describe('A parsed test with explicit assertion checks and effective thresholds.');
export const loadedSchema = z
	.object({
		config: configSchema,
		tests: z.array(resolvedTestSchema),
		problems: z.array(problemSchema)
	})
	.describe('Project settings, resolved tests and any validation problems.');

export const projectFileSchema = z
	.object({
		file: z.string(),
		value: z.unknown(),
		locate: z.function({
			input: [z.array(z.union([z.string(), z.number()]))],
			output: problemSchema.pick({ line: true, column: true })
		})
	})
	.describe('Parsed YAML with a lookup from field paths to source locations.');

/** Project defaults and ignored paths. */
export type Config = z.infer<typeof configSchema>;
/** A test as authored in YAML, before defaults are applied. */
export type Definition = z.input<typeof definitionSchema>;
/** A parsed test with explicit assertion checks and effective thresholds. */
export type ResolvedTest = z.infer<typeof resolvedTestSchema>;
/** Project settings, resolved tests and any validation problems. */
export type Loaded = z.infer<typeof loadedSchema>;
/** Parsed YAML with a lookup from field paths to source locations. */
export type ProjectFile = z.infer<typeof projectFileSchema>;
