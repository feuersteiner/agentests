import type { z } from 'zod';
import { AgentTestConfigSchema } from '../types.ts';
import type { AgentTestConfig } from '../types.ts';
import { describeIssues } from '../helpers/issues.ts';
import { globProblems } from '../helpers/patterns.ts';

/** Validate a parsed value as a config, or throw `path: message` lines: every schema problem; else, once the schema passes, every rule problem. */
export const validateConfig = (value: unknown): AgentTestConfig => {
	const result = AgentTestConfigSchema.safeParse(value);
	if (!result.success) throw new Error(schemaProblems(result.error.issues).join('\n'));
	const problems = configProblems(result.data);
	if (problems.length) throw new Error(problems.join('\n'));
	return result.data;
};

/** Config sections agentests no longer reads, each with why it goes: `select` and `assert` held only a `threshold`, and `reasoning` named the removed reasoning model. */
const REMOVED_SECTIONS: Record<string, string> = {
	select: 'the config takes no threshold',
	assert: 'the config takes no threshold',
	reasoning: 'the decision model judges every assertion'
};

/** Schema problems as `path: message` lines; a removed section says to remove it instead of `Unknown field`. */
const schemaProblems = (issues: z.core.$ZodIssue[]): string[] =>
	issues.flatMap((issue) => {
		if (issue.code !== 'unrecognized_keys' || issue.path.length) return describeIssues([issue]);
		const removed = issue.keys.filter((key) => Object.hasOwn(REMOVED_SECTIONS, key));
		const unknown = issue.keys.filter((key) => !Object.hasOwn(REMOVED_SECTIONS, key));
		return [
			...removed.map(
				(key) => `${key}: No longer supported; ${REMOVED_SECTIONS[key]}, so remove this section`
			),
			...(unknown.length ? describeIssues([{ ...issue, keys: unknown }]) : [])
		];
	});

/** Problems the schema cannot express: an unsafe decision model URL and leading `!` ignore globs. */
const configProblems = (config: AgentTestConfig): string[] => [
	...(isSafeUrl(config.decision.url)
		? []
		: ['decision.url: Expected HTTPS or HTTP localhost without credentials, query, or fragment']),
	...globProblems('ignore', config.ignore)
];

/** Whether a model URL is HTTPS, or HTTP on localhost, without credentials, query, or fragment. */
const isSafeUrl = (value: string): boolean => {
	const url = new URL(value);
	return (
		!url.username &&
		!url.password &&
		!value.includes('?') &&
		!value.includes('#') &&
		(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'))
	);
};
