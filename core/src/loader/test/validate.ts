import type { z } from 'zod';
import { AgentTestSchema } from '../types.ts';
import type { AgentTestDefinition } from '../types.ts';
import { describeIssues } from '../helpers/issues.ts';
import { globProblems, patterns } from '../helpers/patterns.ts';

/** The newest test.yaml format version this package validates. */
export const LATEST_VERSION = 1;

/** Validate a parsed value as the latest Test shape, or throw `path: message` lines: the version problem alone; else every schema problem; else, once the schema passes, every rule problem. */
export const validateTest = (value: unknown): AgentTestDefinition => {
	const version =
		typeof value === 'object' && value !== null && 'version' in value ? value.version : undefined;
	if (typeof version !== 'number' || !Number.isInteger(version))
		throw new Error(`version: Required as an integer, e.g. \`version: ${LATEST_VERSION}\``);
	if (version > LATEST_VERSION)
		throw new Error(
			`version: ${version} is newer than this package supports (${LATEST_VERSION}); upgrade agentests`
		);
	const result = AgentTestSchema.safeParse(value);
	if (!result.success) throw new Error(schemaProblems(result.error.issues).join('\n'));
	const problems = testProblems(result.data);
	if (problems.length) throw new Error(problems.join('\n'));
	return result.data;
};

/** Assertion fields agentests no longer reads: the statement they held is now the assertion's `description`. */
const REMOVED_FIELDS = ['decide', 'reason'];

/** Schema problems as `path: message` lines; a removed assertion field says where its statement goes instead of `Unknown field`. */
const schemaProblems = (issues: z.core.$ZodIssue[]): string[] =>
	issues.flatMap((issue) => {
		if (issue.code !== 'unrecognized_keys' || issue.path.length !== 2 || issue.path[0] !== 'assert')
			return describeIssues([issue]);
		const removed = issue.keys.filter((key) => REMOVED_FIELDS.includes(key));
		const unknown = issue.keys.filter((key) => !REMOVED_FIELDS.includes(key));
		return [
			...removed.map(
				(key) =>
					`${[...issue.path, key].join('.')}: No longer supported; write its statement as the assertion's \`description\``
			),
			...(unknown.length ? describeIssues([{ ...issue, keys: unknown }]) : [])
		];
	});

/** Problems the schema cannot express: a `warn` threshold above `fail`, after defaults, duplicate assertion ids, invalid regexes, leading `!` globs. */
const testProblems = (test: AgentTestDefinition): string[] => {
	const { warn, fail } = test.thresholds;
	const ids = new Set<string>();
	const greps = [
		...patterns('select.grep', test.select?.grep),
		...test.assert.flatMap((entry, index) => patterns(`assert.${index}.grep`, entry.grep))
	];
	return [
		...(warn > fail ? [`thresholds.warn: Must not exceed thresholds.fail (${fail})`] : []),
		...test.assert.flatMap(({ id }, index) => {
			const duplicate = ids.has(id);
			ids.add(id);
			return duplicate ? [`assert.${index}.id: Duplicate assertion id`] : [];
		}),
		...greps.flatMap(([path, pattern]) =>
			compiles(pattern) ? [] : [`${path}: Invalid regular expression`]
		),
		...globProblems('select.glob', test.select?.glob)
	];
};

const compiles = (pattern: string): boolean => {
	try {
		new RegExp(pattern);
		return true;
	} catch {
		return false;
	}
};
