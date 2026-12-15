import { FileKindEnum } from 'simpfs';
import type { chain } from 'simpfs';
import { z } from 'zod';

const kinds = Object.values(FileKindEnum).map((kind) => `${kind}` as const);
export const targetSchema = z.enum(kinds).describe('The simpfs source kind a test evaluates.');

type GitScope = NonNullable<Parameters<ReturnType<typeof chain>['git']>[0]>;
const gitScopeSchema: z.ZodType<GitScope> = z.union([
	z.enum(['changed', 'staged']),
	z.strictObject({ base: z.string().min(1) })
]);
export const scopeSchema = gitScopeSchema
	.or(z.literal('all'))
	.describe('Git selection or all eligible sources.');

/** A simpfs source kind, written as a string in YAML. */
export type Target = z.infer<typeof targetSchema>;
/** A simpfs Git selection, or `all` to skip Git filtering. */
export type Scope = z.infer<typeof scopeSchema>;
export type { Source } from 'simpfs';
