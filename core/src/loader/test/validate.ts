import type { z } from 'zod';
import { AgentTestSchema, LATEST_VERSION } from '../types.ts';
import type { AgentTestDefinition } from '../types.ts';
import type { AgentTestGateCondition } from '../../gate/types.ts';
import type { AgentTestSelectFilters } from '../../select/types.ts';
import { describeIssues } from '../helpers/issues.ts';
import { globProblems, patterns } from '../helpers/patterns.ts';

/** Validate a parsed value as the latest Test shape, or throw `path: message` lines: the version problem alone, for a `version` that is not an integer, is below 1, the first format, or is newer than `LATEST_VERSION`, which says to upgrade agentests; else every schema problem; else, once the schema passes, every rule problem. */
export const validateTest = (value: unknown): AgentTestDefinition => {
	const version =
		typeof value === 'object' && value !== null && 'version' in value ? value.version : undefined;
	if (typeof version !== 'number' || !Number.isInteger(version))
		throw new Error(`version: Required as an integer, e.g. \`version: ${LATEST_VERSION}\``);
	if (version < 1)
		throw new Error(`version: Must be at least 1, e.g. \`version: ${LATEST_VERSION}\``);
	if (version > LATEST_VERSION)
		throw new Error(
			`version: ${version} is newer than this package supports (${LATEST_VERSION}); upgrade agentests`
		);
	const result = AgentTestSchema.safeParse(value);
	if (!result.success)
		throw new Error(
			schemaProblems(result.error.issues.flatMap((issue) => selectIssues(issue, value))).join('\n')
		);
	const problems = testProblems(result.data, value);
	if (problems.length) throw new Error(problems.join('\n'));
	return result.data;
};

/** Assertion fields agentests no longer reads: the statement they held is now the assertion's `description`. */
const REMOVED_FIELDS = ['decide', 'reason'];

/**
 * A `select` that fits neither form reports the problems of the form it is written in: a list, as a
 * list of selectors; a map, as a map of filters; anything else, the message naming both forms. Other
 * issues pass through. `value` is the parsed test.yaml.
 */
const selectIssues = (issue: z.core.$ZodIssue, value: unknown): z.core.$ZodIssue[] => {
	if (issue.code !== 'invalid_union' || issue.path.length !== 1 || issue.path[0] !== 'select')
		return [issue];
	const select = (value as { select?: unknown }).select;
	const form = Array.isArray(select)
		? issue.errors[1]
		: typeof select === 'object' && select !== null
			? issue.errors[0]
			: undefined;
	if (form === undefined) return [issue];
	return form.map((nested) => ({ ...nested, path: [...issue.path, ...nested.path] }));
};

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

/** A `warn` threshold above `fail`, after defaults, reported at the threshold the Test wrote, naming the default of the other when it left that one out; `value` is the parsed test.yaml the schema accepted. */
const thresholdProblems = (
	value: unknown,
	{ warn, fail }: AgentTestDefinition['thresholds']
): string[] => {
	if (warn <= fail) return [];
	const written = (value as { thresholds?: object }).thresholds ?? {};
	if (!Object.hasOwn(written, 'warn'))
		return [`thresholds.fail: Must not be below warn, which defaults to ${warn}; set warn too`];
	if (!Object.hasOwn(written, 'fail'))
		return [`thresholds.warn: Must not exceed fail, which defaults to ${fail}; set fail too`];
	return [`thresholds.warn: Must not exceed thresholds.fail (${fail})`];
};

/** Each selector with its issue path: the map of filters at `select`, each selector of a list at `select.<index>`; none without a select. */
const selectors = (select: AgentTestDefinition['select']): [string, AgentTestSelectFilters][] => {
	if (select === undefined) return [];
	if (!Array.isArray(select)) return [['select', select]];
	return select.map((selector, index) => [`select.${index}`, selector]);
};

/** A problem at each selector of a list whose id an earlier selector already took. */
const selectorIdProblems = (select: AgentTestDefinition['select']): string[] => {
	if (!Array.isArray(select)) return [];
	const ids = new Set<string>();
	return select.flatMap(({ id }, index) => {
		const duplicate = ids.has(id);
		ids.add(id);
		return duplicate ? [`select.${index}.id: Duplicate selector id`] : [];
	});
};

/**
 * A problem at an assertion's `grep` beside a `count`, which judges without the model, so the grep
 * would gate nothing, and at `count.lines` on an assertion judged line by line, where every input
 * is one line.
 */
const assertCountProblems = ({ assert }: AgentTestDefinition): string[] =>
	assert.flatMap(({ grep, count, each }, index) => [
		...(grep !== undefined && count !== undefined
			? [
					`assert.${index}.grep: Not allowed with count, which judges without the model; count a pattern with count.mentions`
				]
			: []),
		...(count?.lines !== undefined && each === 'line'
			? [
					`assert.${index}.count.lines: Not allowed with each: line, where every input is one line; set each: file`
				]
			: [])
	]);

/** Problems the schema cannot express: a `warn` threshold above `fail`, after defaults, duplicate assertion and selector ids, gate problems, a `grep` or `count.lines` an assertion's `count` rules out, invalid regexes, leading `!` globs. */
const testProblems = (test: AgentTestDefinition, value: unknown): string[] => {
	const ids = new Set<string>();
	const greps = [
		...selectors(test.select).flatMap(([path, { grep, count }]) => [
			...patterns(`${path}.grep`, grep),
			...patterns(`${path}.count.mentions.pattern`, count?.mentions?.pattern)
		]),
		...test.assert.flatMap((entry, index) => [
			...patterns(`assert.${index}.grep`, entry.grep),
			...patterns(`assert.${index}.count.mentions.pattern`, entry.count?.mentions?.pattern)
		])
	];
	return [
		...thresholdProblems(value, test.thresholds),
		...selectorIdProblems(test.select),
		...test.assert.flatMap(({ id }, index) => {
			const duplicate = ids.has(id);
			ids.add(id);
			return duplicate ? [`assert.${index}.id: Duplicate assertion id`] : [];
		}),
		...(test.gate ?? []).flatMap((condition, index) =>
			gateProblems(`gate.${index}`, condition, ids)
		),
		...assertCountProblems(test),
		...greps.flatMap(([path, pattern]) =>
			compiles(pattern) ? [] : [`${path}: Invalid regular expression`]
		),
		...selectors(test.select).flatMap(([path, { glob }]) => globProblems(`${path}.glob`, glob))
	];
};

/** A condition's problems, nested ones included: an id that names no assertion of the Test, and a `count` above the number of assertions, which no source can reach. */
const gateProblems = (
	path: string,
	{ fail, warn, count, and, or }: AgentTestGateCondition,
	ids: Set<string>
): string[] => [
	...unknownIds(`${path}.fail`, fail, ids),
	...unknownIds(`${path}.warn`, warn, ids),
	...countProblems(`${path}.count.fail`, count?.fail, ids.size),
	...countProblems(`${path}.count.warn`, count?.warn, ids.size),
	...(and ?? []).flatMap((nested, index) => gateProblems(`${path}.and.${index}`, nested, ids)),
	...(or ?? []).flatMap((nested, index) => gateProblems(`${path}.or.${index}`, nested, ids))
];

/** A problem for each id given that names no assertion of the Test. */
const unknownIds = (
	path: string,
	given: string | string[] | undefined,
	ids: Set<string>
): string[] =>
	patterns(path, given).flatMap(([at, id]) => (ids.has(id) ? [] : [`${at}: Unknown assertion id`]));

/** A problem when a `count` needs more assertions than the Test has. */
const countProblems = (path: string, needed: number | undefined, assertions: number): string[] =>
	needed !== undefined && needed > assertions
		? [`${path}: Exceeds the number of assertions (${assertions})`]
		: [];

const compiles = (pattern: string): boolean => {
	try {
		new RegExp(pattern);
		return true;
	} catch {
		return false;
	}
};
