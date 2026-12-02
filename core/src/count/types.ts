import { z } from 'zod';
import { AgentTestParamSchema, BoundsSchema, boundFields, checkBounds } from '../types.ts';

/**
 * Mentions to count, with their bounds: `word`, a word or phrase matched whole and in any case, or
 * `pattern`, a regular expression in the dialect of `grep`, matched as written; exactly one of the
 * two. Each item of a list is counted on its own and the counts are added. The loader rejects a
 * `pattern` that does not compile.
 */
const MentionsSchema = z
	.strictObject({
		word: AgentTestParamSchema.optional(),
		pattern: AgentTestParamSchema.optional(),
		...boundFields
	})
	.superRefine((mentions, context) => {
		if ((mentions.word === undefined) === (mentions.pattern === undefined))
			context.addIssue({ code: 'custom', message: 'Requires word or pattern, not both' });
		checkBounds(mentions, context);
	});
export type AgentTestMentions = z.infer<typeof MentionsSchema>;

/**
 * A `count`: what is counted in each input and the bounds it must keep, every unit given being
 * checked, each by the rules of the count engine. `lines`: lines, a final line ending adding none.
 * `words`: words. `chars`: chars. `mentions`: matches of words or patterns. At least one unit is
 * required.
 */
export const CountSchema = z
	.strictObject({
		lines: BoundsSchema.optional(),
		words: BoundsSchema.optional(),
		chars: BoundsSchema.optional(),
		mentions: MentionsSchema.optional()
	})
	.refine(
		(count) => Object.values(count).some((bounds) => bounds !== undefined),
		'Requires lines, words, chars, or mentions'
	);
export type AgentTestCount = z.infer<typeof CountSchema>;
