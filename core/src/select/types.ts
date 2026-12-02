import { z } from 'zod';
import { AgentTestParamSchema, IdSchema } from '../types.ts';
import { CountSchema } from '../count/types.ts';

const REQUIRES = 'Requires glob, grep, count, or decide';

const SELECTORS = 'Expected a nonempty list of selectors';

/** The filters, run in this order: glob on the path, then grep, count, and decide on the whole content; a list inside glob, grep, or decide is an OR, and every unit of a count must keep its bounds. */
const filters = {
	glob: AgentTestParamSchema.optional(),
	grep: AgentTestParamSchema.optional(),
	count: CountSchema.optional(),
	decide: AgentTestParamSchema.optional()
};

/** True when at least one filter is given. */
const hasFilter = (select: {
	glob?: unknown;
	grep?: unknown;
	count?: unknown;
	decide?: unknown;
}): boolean =>
	select.glob !== undefined ||
	select.grep !== undefined ||
	select.count !== undefined ||
	select.decide !== undefined;

/** Filters that pick the sources a Test inspects, written as one map; at least one is required. */
const SelectFiltersSchema = z.strictObject(filters).refine(hasFilter, REQUIRES);
export type AgentTestSelectFilters = z.infer<typeof SelectFiltersSchema>;

/** One selector of a list: a lowercase kebab-case `id`, unique among the Test's selectors (the loader rejects a repeat), and its own filters; at least one filter is required. The id is carried as data that nothing reads yet. */
const SelectorSchema = z.strictObject({ id: IdSchema, ...filters }).refine(hasFilter, REQUIRES);
export type AgentTestSelector = z.infer<typeof SelectorSchema>;

/**
 * A Test's `select`: one map of filters, or a nonempty list of selectors. A source is selected when
 * it passes every filter of the map, or of at least one selector of the list.
 */
export const SelectSchema = z.union(
	[SelectFiltersSchema, z.array(SelectorSchema, SELECTORS).min(1, SELECTORS)],
	{ error: 'Expected a map of filters or a nonempty list of selectors' }
);
export type AgentTestSelect = z.infer<typeof SelectSchema>;
