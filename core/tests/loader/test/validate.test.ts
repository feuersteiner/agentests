import { describe, expect, test } from 'bun:test';
import { LATEST_VERSION, validateTest } from '../../../src/loader/index.ts';
import { validTest } from '../../helpers/fixtures.ts';
import type { AgentTestDefinition } from '../../../src/loader/index.ts';

const ASSERTION = validTest().assert[0]!;

/** The lines of the error validateTest throws for the value, sorted; empty when it validates. */
const problemsOf = (value: unknown): string[] => {
	try {
		validateTest(value);
		return [];
	} catch (error) {
		return (error as Error).message.split('\n').sort();
	}
};

/** validTest with its one assertion changed by `fields`; undefined fields are removed. */
const withAssertion = (fields: Record<string, unknown>): Record<string, unknown> => ({
	...validTest(),
	assert: [JSON.parse(JSON.stringify({ ...ASSERTION, ...fields }))]
});

describe('validateTest', () => {
	test('a valid Test is returned as given', () => {
		expect(validateTest(validTest())).toStrictEqual(validTest());
	});

	test.each([
		['missing', undefined],
		['text', '1'],
		['a fraction', 1.5],
		['null', null],
		['a newer version as text', '2'],
		['a boolean', true],
		['infinite', Infinity]
	])('version is required as an integer (%s)', (_name, version) => {
		expect(problemsOf({ ...validTest(), version })).toEqual([
			'version: Required as an integer, e.g. `version: 1`'
		]);
	});

	test('the latest version is 1, the format the package on npm reads', () => {
		expect(LATEST_VERSION).toBe(1);
		expect(problemsOf({ ...validTest(), version: LATEST_VERSION })).toEqual([]);
	});

	test.each([LATEST_VERSION + 1, 99, 1e21])(
		'a version newer than supported (%p) says to upgrade agentests',
		(version) => {
			expect(problemsOf({ ...validTest(), version })).toEqual([
				`version: ${version} is newer than this package supports (${LATEST_VERSION}); upgrade agentests`
			]);
		}
	);

	test.each([0, -1, -2])('a version below 1 (%p) must be at least 1', (version) => {
		expect(problemsOf({ ...validTest(), version })).toEqual([
			'version: Must be at least 1, e.g. `version: 1`'
		]);
	});

	test.each([
		['missing', undefined, 'version: Required as an integer, e.g. `version: 1`'],
		['below 1', 0, 'version: Must be at least 1, e.g. `version: 1`'],
		[
			'newer',
			LATEST_VERSION + 1,
			`version: ${LATEST_VERSION + 1} is newer than this package supports (${LATEST_VERSION}); upgrade agentests`
		]
	])(
		'a version problem (%s) is reported alone, without the other problems',
		(_name, version, line) => {
			const value = { ...withAssertion({ decide: 'Is it fine?' }), owner: 'me', version };
			expect(problemsOf(value)).toEqual([line]);
		}
	);

	test.each([
		['the root', { ...validTest(), owner: 'me' }, 'owner'],
		['select', { ...validTest(), select: { glob: 'src/**', files: 'a' } }, 'select.files'],
		['an assertion', withAssertion({ severity: 'high' }), 'assert.0.severity']
	])('an unknown field is rejected at %s', (_name, value, path) => {
		expect(problemsOf(value)).toEqual([`${path}: Unknown field`]);
	});

	test.each(['No-Todo', 'no_todo', 'no todo', 'no--todo', '-no-todo', 'no-todo-', ''])(
		'an id must be lowercase kebab-case (%p is rejected)',
		(id) => {
			expect(problemsOf({ ...validTest(), id })).toEqual([
				'id: Expected a lowercase kebab-case id'
			]);
			expect(problemsOf(withAssertion({ id }))).toEqual([
				'assert.0.id: Expected a lowercase kebab-case id'
			]);
		}
	);

	test.each(['a', 'no-todo', 'rule-2-of-3'])('a lowercase kebab-case id (%p) is accepted', (id) => {
		expect(problemsOf({ ...validTest(), id })).toEqual([]);
	});

	test.each([
		['title', { ...validTest(), title: '  ' }, 'title'],
		['description', { ...validTest(), description: '' }, 'description'],
		['assertion description', withAssertion({ description: '\t' }), 'assert.0.description'],
		['assertion error', withAssertion({ error: ' \n ' }), 'assert.0.error']
	])('blank text is rejected (%s)', (_name, value, path) => {
		expect(problemsOf(value)).toEqual([`${path}: Must not be blank`]);
	});

	test('select is optional', () => {
		const withoutSelect = JSON.parse(
			JSON.stringify({ ...validTest(), select: undefined })
		) as AgentTestDefinition;
		expect(validateTest(withoutSelect)).toStrictEqual(withoutSelect);
	});

	test.each([
		['glob', { glob: 'src/**' }],
		['grep', { grep: 'TODO' }],
		['decide', { decide: 'Is it code?' }]
	])('select with only %s is accepted', (_name, select) => {
		expect(problemsOf({ ...validTest(), select })).toEqual([]);
	});

	test('select without glob, grep, count, or decide is rejected', () => {
		expect(problemsOf({ ...validTest(), select: {} })).toEqual([
			'select: Requires glob, grep, count, or decide'
		]);
	});

	test.each([
		['empty', []],
		['missing', undefined]
	])('assert must be a nonempty list (%s)', (_name, assert) => {
		const problems = problemsOf({ ...validTest(), assert });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith('assert: ');
	});

	test.each(['id', 'description', 'error'])('an assertion requires %s', (field) => {
		const problems = problemsOf(withAssertion({ [field]: undefined }));
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith(`assert.0.${field}: `);
	});

	test.each([
		['with grep', { grep: 'TODO' }],
		['without grep', { grep: undefined }]
	])('an assertion %s is accepted: its description is what the model judges', (_name, fields) => {
		expect(problemsOf(withAssertion(fields))).toEqual([]);
	});

	const REMOVED = "No longer supported; write its statement as the assertion's `description`";

	test.each(['decide', 'reason'])(
		'%s on an assertion is rejected, pointing to the description',
		(field) => {
			expect(problemsOf(withAssertion({ [field]: 'Is there a TODO?' }))).toEqual([
				`assert.0.${field}: ${REMOVED}`
			]);
		}
	);

	test('decide and reason beside an unknown field on an assertion are each reported', () => {
		const value = withAssertion({ decide: 'Done?', reason: 'Done?', severity: 'high' });
		expect(problemsOf(value)).toEqual([
			`assert.0.decide: ${REMOVED}`,
			`assert.0.reason: ${REMOVED}`,
			'assert.0.severity: Unknown field'
		]);
	});

	test('decide outside an assertion is not a removed field: select keeps it, the root rejects it as unknown', () => {
		expect(problemsOf({ ...validTest(), select: { decide: 'Is it code?' } })).toEqual([]);
		expect(problemsOf({ ...validTest(), decide: 'Is it code?' })).toEqual([
			'decide: Unknown field'
		]);
	});

	test.each<[string, unknown, { warn: number; fail: number }]>([
		['missing', undefined, { warn: 0.25, fail: 0.75 }],
		['an empty object', {}, { warn: 0.25, fail: 0.75 }],
		['only warn', { warn: 0.1 }, { warn: 0.1, fail: 0.75 }],
		['only fail', { fail: 0.9 }, { warn: 0.25, fail: 0.9 }],
		['both', { warn: 0.4, fail: 0.6 }, { warn: 0.4, fail: 0.6 }],
		['warn equal to fail', { warn: 0.5, fail: 0.5 }, { warn: 0.5, fail: 0.5 }],
		['the range ends', { warn: 0, fail: 1 }, { warn: 0, fail: 1 }]
	])(
		'thresholds %s gives %p, each missing one taking its default',
		(_name, thresholds, expected) => {
			const value = JSON.parse(JSON.stringify({ ...validTest(), thresholds })) as unknown;
			expect(validateTest(value).thresholds).toStrictEqual(expected);
		}
	);

	test.each([
		['warn below 0', { warn: -0.1 }, 'thresholds.warn'],
		['warn above 1', { warn: 1.1, fail: 1 }, 'thresholds.warn'],
		['fail below 0', { warn: 0, fail: -1 }, 'thresholds.fail'],
		['fail above 1', { fail: 2 }, 'thresholds.fail'],
		['warn as text', { warn: '0.25' }, 'thresholds.warn'],
		['fail as null', { fail: null }, 'thresholds.fail'],
		['fail infinite', { fail: Infinity }, 'thresholds.fail']
	])('a threshold out of 0 to 1 or not a number is rejected (%s)', (_name, thresholds, path) => {
		expect(problemsOf({ ...validTest(), thresholds })).toEqual([
			`${path}: Expected a number from 0 to 1`
		]);
	});

	test.each([
		['a number', 0.5],
		['a list', [0.25, 0.75]],
		['null', null]
	])('thresholds as %s is rejected', (_name, thresholds) => {
		const problems = problemsOf({ ...validTest(), thresholds });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith('thresholds: ');
	});

	test('an unknown field in thresholds is rejected', () => {
		expect(problemsOf({ ...validTest(), thresholds: { warn: 0.2, block: 0.9 } })).toEqual([
			'thresholds.block: Unknown field'
		]);
	});

	test.each([
		[
			'both given',
			{ warn: 0.8, fail: 0.6 },
			'thresholds.warn: Must not exceed thresholds.fail (0.6)'
		],
		[
			'warn above the default fail',
			{ warn: 0.9 },
			'thresholds.warn: Must not exceed fail, which defaults to 0.75; set fail too'
		],
		[
			'fail below the default warn',
			{ fail: 0.2 },
			'thresholds.fail: Must not be below warn, which defaults to 0.25; set warn too'
		]
	])(
		'a warn above fail is rejected (%s), at the threshold written, naming a default it is compared with',
		(_name, thresholds, problem) => {
			expect(problemsOf({ ...validTest(), thresholds })).toEqual([problem]);
		}
	);

	test('a duplicate assertion id is rejected at the repeat', () => {
		const assert = [ASSERTION, { ...ASSERTION, id: 'other' }, ASSERTION];
		expect(problemsOf({ ...validTest(), assert })).toEqual(['assert.2.id: Duplicate assertion id']);
	});

	test.each([
		['select.grep', { ...validTest(), select: { grep: '(' } }, 'select.grep'],
		['select.grep list', { ...validTest(), select: { grep: ['ok', '[a'] } }, 'select.grep.1'],
		['an assertion grep', withAssertion({ grep: '*TODO' }), 'assert.0.grep'],
		['an assertion grep list', withAssertion({ grep: ['TODO', 'a{2,1}'] }), 'assert.0.grep.1']
	])('an invalid regular expression in %s is rejected', (_name, value, path) => {
		expect(problemsOf(value)).toEqual([`${path}: Invalid regular expression`]);
	});

	test.each([
		['text', 'src/**/*.ts'],
		['a list', ['src/**/*.ts', 'lib/**/*.ts']]
	])('a param may be %s', (_name, glob) => {
		expect(validateTest({ ...validTest(), select: { glob } }).select).toEqual({ glob });
	});

	test.each([
		['an empty list', []],
		['a number', 3],
		['a list holding blank text', ['src/**', ' ']],
		['blank text', '']
	])('a param may not be %s', (_name, glob) => {
		const problems = problemsOf({ ...validTest(), select: { glob } });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith('select.glob');
	});

	test('several schema problems are all reported, one per line, as path: message', () => {
		const value = { ...validTest(), id: 'Bad', title: ' ', owner: 'me', select: {} };
		expect(problemsOf(value)).toEqual([
			'id: Expected a lowercase kebab-case id',
			'owner: Unknown field',
			'select: Requires glob, grep, count, or decide',
			'title: Must not be blank'
		]);
	});

	test('several rule problems are all reported, one per line, as path: message', () => {
		const value = {
			...validTest(),
			select: { grep: '(' },
			assert: [ASSERTION, { ...ASSERTION, grep: ')' }]
		};
		expect(problemsOf(value)).toEqual([
			'assert.1.grep: Invalid regular expression',
			'assert.1.id: Duplicate assertion id',
			'select.grep: Invalid regular expression'
		]);
	});

	test('a Test with a schema problem and a rule problem reports only the schema problem', () => {
		const value = { ...validTest(), owner: 'me', select: { grep: '(' } };
		expect(problemsOf(value)).toEqual(['owner: Unknown field']);
	});

	test('a Test with a valid schema reports every rule problem, a leading ! glob included', () => {
		const value = {
			...validTest(),
			select: { glob: ['src/**', '!src/gen/**'], grep: '(' },
			assert: [ASSERTION, ASSERTION]
		};
		expect(problemsOf(value)).toEqual([
			'assert.1.id: Duplicate assertion id',
			'select.glob.1: Globs cannot start with "!"; exclude with an extglob like "!(pattern)"',
			'select.grep: Invalid regular expression'
		]);
	});
});

/** validTest with the assertions `subject-baits`, `sender-looks-forged`, and `asks-for-money`, and the given gate. */
const withGate = (gate: unknown): Record<string, unknown> => ({
	...validTest(),
	gate,
	assert: ['subject-baits', 'sender-looks-forged', 'asks-for-money'].map((id) => ({
		...ASSERTION,
		id
	}))
});

describe('validateTest gate', () => {
	test('a Test without a gate has none, and no default', () => {
		expect('gate' in validateTest(validTest())).toBe(false);
	});

	test.each<[string, unknown]>([
		[
			'the issue gate',
			[
				{ warn: ['subject-baits', 'sender-looks-forged'] },
				{ fail: ['sender-looks-forged', 'asks-for-money'] },
				{ count: { fail: 3, warn: 2 } }
			]
		],
		[
			'the nested issue gate',
			[
				{
					fail: 'subject-baits',
					or: [{ warn: 'sender-looks-forged' }, { warn: 'asks-for-money' }]
				}
			]
		],
		['one id', [{ fail: 'asks-for-money' }]],
		['count with fail alone', [{ count: { fail: 1 } }]],
		['count with warn alone, as high as the assertions', [{ count: { warn: 3 } }]],
		[
			'every key in one item',
			[
				{
					fail: 'subject-baits',
					warn: 'asks-for-money',
					count: { warn: 2 },
					and: [{ fail: 'asks-for-money' }],
					or: [{ warn: 'sender-looks-forged' }]
				}
			]
		],
		['and nested in or nested in and', [{ and: [{ or: [{ and: [{ fail: 'subject-baits' }] }] }] }]]
	])('%s is accepted and returned as given', (_name, gate) => {
		expect(problemsOf(withGate(gate))).toEqual([]);
		expect(validateTest(withGate(gate)).gate).toEqual(gate as never);
	});

	test.each<[string, unknown, string[]]>([
		['an empty list', [], ['gate: Expected a nonempty list of conditions']],
		[
			'a map instead of a list',
			{ fail: 'subject-baits' },
			['gate: Expected a nonempty list of conditions']
		],
		['an id instead of a list', 'subject-baits', ['gate: Expected a nonempty list of conditions']],
		['an empty item', [{}], ['gate.0: Requires one of: fail, warn, count, and, or']],
		[
			'an item that is not a map',
			[null],
			['gate.0: Invalid input: expected object, received null']
		],
		[
			'an unknown key beside a known one',
			[{ fail: 'subject-baits', none: 'asks-for-money' }],
			['gate.0.none: Unknown field']
		],
		[
			'an unknown key alone',
			[{ fial: 'subject-baits' }],
			['gate.0.fial: Unknown field', 'gate.0: Requires one of: fail, warn, count, and, or']
		],
		[
			'an empty id list',
			[{ fail: [] }],
			['gate.0.fail: Expected a nonempty list of assertion ids']
		],
		[
			'an id that is not text',
			[{ warn: 3 }],
			['gate.0.warn: Expected an assertion id or a nonempty list of assertion ids']
		],
		[
			'an id that is not kebab-case',
			[{ fail: 'Asks_For_Money' }],
			['gate.0.fail: Expected a lowercase kebab-case id']
		],
		['an empty count', [{ count: {} }], ['gate.0.count: Requires fail or warn']],
		[
			'a count that is not a map',
			[{ count: 2 }],
			['gate.0.count: Invalid input: expected object, received number']
		],
		[
			'a count of 0',
			[{ count: { fail: 0 } }],
			['gate.0.count.fail: Expected a whole number of at least 1']
		],
		[
			'a negative count',
			[{ count: { warn: -1 } }],
			['gate.0.count.warn: Expected a whole number of at least 1']
		],
		[
			'a fractional count',
			[{ count: { fail: 1.5 } }],
			['gate.0.count.fail: Expected a whole number of at least 1']
		],
		[
			'a count as text',
			[{ count: { warn: '2' } }],
			['gate.0.count.warn: Expected a whole number of at least 1']
		],
		[
			'an unknown key in count',
			[{ count: { fail: 1, pass: 1 } }],
			['gate.0.count.pass: Unknown field']
		],
		['an empty and', [{ and: [] }], ['gate.0.and: Expected a nonempty list of conditions']],
		[
			'an or that is not a list',
			[{ or: { fail: 'subject-baits' } }],
			['gate.0.or: Expected a nonempty list of conditions']
		],
		[
			'an empty item nested in or',
			[{ or: [{}] }],
			['gate.0.or.0: Requires one of: fail, warn, count, and, or']
		],
		[
			'a problem nested deep',
			[{ and: [{ or: [{ count: { fail: 0 } }] }] }],
			['gate.0.and.0.or.0.count.fail: Expected a whole number of at least 1']
		]
	])('%s is rejected', (_name, gate, problems) => {
		expect(problemsOf(withGate(gate))).toEqual(problems);
	});

	test.each<[string, unknown, string[]]>([
		['an id', [{ fail: 'is-spam' }], ['gate.0.fail: Unknown assertion id']],
		[
			'ids in a list',
			[{ warn: ['subject-baits', 'is-spam', 'no-link'] }],
			['gate.0.warn.1: Unknown assertion id', 'gate.0.warn.2: Unknown assertion id']
		],
		[
			'ids nested in and and or',
			[{ fail: 'subject-baits' }, { and: [{ or: [{ warn: 'is-spam' }] }, { fail: 'no-link' }] }],
			['gate.1.and.0.or.0.warn: Unknown assertion id', 'gate.1.and.1.fail: Unknown assertion id']
		]
	])(
		'a gate naming an id that is no assertion of the Test is rejected: %s',
		(_name, gate, problems) => {
			expect(problemsOf(withGate(gate))).toEqual(problems);
		}
	);

	test('an assertion id of another Test is unknown here', () => {
		expect(problemsOf({ ...validTest(), gate: [{ fail: 'subject-baits' }] })).toEqual([
			'gate.0.fail: Unknown assertion id'
		]);
	});

	test.each([
		['fail', [{ count: { fail: 4 } }], 'gate.0.count.fail'],
		['warn', [{ or: [{ count: { warn: 5 } }] }], 'gate.0.or.0.count.warn']
	])(
		'a count above the number of assertions, which no source can reach, is rejected (%s)',
		(_name, gate, path) => {
			expect(problemsOf(withGate(gate))).toEqual([`${path}: Exceeds the number of assertions (3)`]);
		}
	);

	test('a gate rule problem is reported only once the schema passes', () => {
		expect(problemsOf({ ...withGate([{ fail: 'is-spam' }]), owner: 'me' })).toEqual([
			'owner: Unknown field'
		]);
	});
});

/** The issue's statements: what the Test, and its one assertion, rely on. */
const TEST_ASSUMES = 'The company publishes customer-facing copy from this repository.';
const ASSERTION_ASSUMES = 'Legal forbids result guarantees in marketing copy.';

describe('validateTest assumes', () => {
	test('a Test without assumes has none, on the Test or an assertion, and no default', () => {
		const definition = validateTest(validTest());
		expect('assumes' in definition).toBe(false);
		expect('assumes' in definition.assert[0]!).toBe(false);
		expect(definition).toStrictEqual(validTest());
	});

	test('assumes on the Test and on an assertion is carried on the loaded Test as given', () => {
		const value = withAssertion({ assumes: ASSERTION_ASSUMES });
		const definition: AgentTestDefinition = validateTest({ ...value, assumes: TEST_ASSUMES });
		expect(definition.assumes).toBe(TEST_ASSUMES);
		expect(definition.assert[0]!.assumes).toBe(ASSERTION_ASSUMES);
		expect(definition).toStrictEqual({ ...value, assumes: TEST_ASSUMES } as AgentTestDefinition);
	});

	test('assumes on one assertion leaves the others and the Test without it', () => {
		const definition = validateTest({
			...validTest(),
			assert: [
				{ ...ASSERTION, assumes: ASSERTION_ASSUMES },
				{ ...ASSERTION, id: 'no-fixme' }
			]
		});
		expect(definition.assert.map((assertion) => assertion.assumes)).toEqual([
			ASSERTION_ASSUMES,
			undefined
		]);
		expect('assumes' in definition).toBe(false);
	});

	test.each([
		['multi-line', 'The company publishes copy from this repository.\nLegal reviews it first.\n'],
		['padded', '  Legal forbids result guarantees.  '],
		['one character', 'x']
	])('nonblank assumes text (%s) is accepted and kept as written', (_name, assumes) => {
		const definition = validateTest({ ...withAssertion({ assumes }), assumes });
		expect(definition.assumes).toBe(assumes);
		expect(definition.assert[0]!.assumes).toBe(assumes);
	});

	test.each([
		['empty', ''],
		['spaces', '   '],
		['tabs and line breaks', '\t\n \n']
	])('blank assumes (%s) is rejected on the Test and on an assertion', (_name, assumes) => {
		expect(problemsOf({ ...validTest(), assumes })).toEqual(['assumes: Must not be blank']);
		expect(problemsOf(withAssertion({ assumes }))).toEqual(['assert.0.assumes: Must not be blank']);
	});

	test.each<[string, unknown, string]>([
		['a number', 1, 'number'],
		['a boolean', true, 'boolean'],
		['null', null, 'null'],
		['a list', [TEST_ASSUMES], 'array'],
		['a map', { text: TEST_ASSUMES }, 'object']
	])(
		'assumes as %s is rejected on the Test and on an assertion: it is text',
		(_name, assumes, type) => {
			const problem = `Invalid input: expected string, received ${type}`;
			expect(problemsOf({ ...validTest(), assumes })).toEqual([`assumes: ${problem}`]);
			expect(problemsOf(withAssertion({ assumes }))).toEqual([`assert.0.assumes: ${problem}`]);
		}
	);

	test('assumes in select or thresholds is an unknown field', () => {
		expect(
			problemsOf({ ...validTest(), select: { glob: 'src/**', assumes: TEST_ASSUMES } })
		).toEqual(['select.assumes: Unknown field']);
		expect(problemsOf({ ...validTest(), thresholds: { assumes: TEST_ASSUMES } })).toEqual([
			'thresholds.assumes: Unknown field'
		]);
	});
});

describe('validateTest each', () => {
	test('an assertion without each judges line by line: each defaults to line', () => {
		const definition = validateTest(withAssertion({ each: undefined }));
		expect(definition.assert[0]!.each).toBe('line');
	});

	test.each(['line', 'file'])('each: %s is accepted and kept as written', (each) => {
		expect(validateTest(withAssertion({ each })).assert[0]!.each).toBe(each);
	});

	test('each is set per assertion: one assertion on file leaves the others on the default', () => {
		const definition = validateTest({
			...validTest(),
			assert: [
				{ ...ASSERTION, each: 'file' },
				{ ...ASSERTION, id: 'no-fixme', each: undefined }
			]
		});
		expect(definition.assert.map(({ each }) => each)).toEqual(['file', 'line']);
	});

	test.each<[string, unknown]>([
		['lines', 'lines'],
		['files', 'files'],
		['a capitalized value', 'File'],
		['another unit', 'sentence'],
		['blank text', ''],
		['a boolean', true],
		['a number', 1],
		['null', null],
		['a list', ['line']],
		['a map', { unit: 'line' }]
	])('each as %s is rejected, naming the values it takes', (_name, each) => {
		expect(problemsOf(withAssertion({ each }))).toEqual(['assert.0.each: Expected line or file']);
	});

	test('each on the Test, in select, or in thresholds is an unknown field', () => {
		expect(problemsOf({ ...validTest(), each: 'file' })).toEqual(['each: Unknown field']);
		expect(problemsOf({ ...validTest(), select: { glob: 'src/**', each: 'file' } })).toEqual([
			'select.each: Unknown field'
		]);
		expect(problemsOf({ ...validTest(), thresholds: { each: 'file' } })).toEqual([
			'thresholds.each: Unknown field'
		]);
	});
});

const SELECTORS = [
	{ id: 'content', glob: 'content/**/*.md' },
	{ id: 'emails', glob: 'emails/**/*.md' }
];

const EITHER_FORM = 'select: Expected a map of filters or a nonempty list of selectors';

describe('validateTest several selectors', () => {
	test('a list of selectors is accepted and kept as written, each id with its filters, in order', () => {
		const value = { ...validTest(), select: SELECTORS };
		expect(validateTest(value)).toStrictEqual(value as AgentTestDefinition);
	});

	test('a map of filters is still accepted and kept as written, with no id', () => {
		const select = { glob: ['content/**/*.md', 'emails/**/*.md'], grep: 'TODO', decide: 'Is it?' };
		expect(validateTest({ ...validTest(), select }).select).toStrictEqual(select);
	});

	test.each([
		['one selector', [{ id: 'only', glob: 'src/**' }]],
		['glob only', [{ id: 'a', glob: 'src/**' }]],
		['grep only', [{ id: 'a', grep: 'TODO' }]],
		['decide only', [{ id: 'a', decide: 'Is it code?' }]],
		['every filter', [{ id: 'a', glob: ['src/**', 'lib/**'], grep: ['TODO'], decide: 'Is it?' }]],
		['an id an assertion also has', [{ id: 'no-todo', glob: 'src/**' }]]
	])('a list of selectors with %s is accepted', (_name, select) => {
		expect(problemsOf({ ...validTest(), select })).toEqual([]);
	});

	test('an empty list is rejected', () => {
		expect(problemsOf({ ...validTest(), select: [] })).toEqual([
			'select: Expected a nonempty list of selectors'
		]);
	});

	test('a selector with only an id is rejected at that selector', () => {
		const select = [SELECTORS[0], { id: 'emails' }];
		expect(problemsOf({ ...validTest(), select })).toEqual([
			'select.1: Requires glob, grep, count, or decide'
		]);
	});

	test('a selector without an id is rejected at its id', () => {
		const problems = problemsOf({ ...validTest(), select: [SELECTORS[0], { glob: 'emails/**' }] });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith('select.1.id: ');
	});

	test.each(['Content', 'con_tent', 'con tent', '-content', ''])(
		'a selector id must be lowercase kebab-case (%p is rejected)',
		(id) => {
			expect(problemsOf({ ...validTest(), select: [{ id, glob: 'src/**' }] })).toEqual([
				'select.0.id: Expected a lowercase kebab-case id'
			]);
		}
	);

	test('a duplicate selector id is rejected at the repeat', () => {
		const select = [...SELECTORS, { id: 'other', grep: 'TODO' }, { id: 'content', grep: 'x' }];
		expect(problemsOf({ ...validTest(), select })).toEqual(['select.3.id: Duplicate selector id']);
	});

	test.each(['files', 'assumes', 'each', 'threshold'])(
		'an unknown field %s on a selector is rejected at that selector',
		(field) => {
			const select = [SELECTORS[0], { ...SELECTORS[1], [field]: 'x' }];
			expect(problemsOf({ ...validTest(), select })).toEqual([`select.1.${field}: Unknown field`]);
		}
	);

	test('an id on the map form is an unknown field', () => {
		expect(problemsOf({ ...validTest(), select: { id: 'content', glob: 'src/**' } })).toEqual([
			'select.id: Unknown field'
		]);
	});

	test.each<[string, unknown]>([
		['text', 'content/**/*.md'],
		['a number', 3],
		['a boolean', true],
		['null', null]
	])('a select that is %s is rejected, naming both forms', (_name, select) => {
		expect(problemsOf({ ...validTest(), select })).toEqual([EITHER_FORM]);
	});

	test('a list holding text instead of a selector is rejected at that item', () => {
		const problems = problemsOf({ ...validTest(), select: [SELECTORS[0], 'emails/**'] });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toStartWith('select.1: ');
	});

	test.each<[string, unknown]>([
		['a number glob', 3],
		['an empty glob list', []],
		['a list holding blank text', ['src/**', ' ']],
		['a blank glob', ' ']
	])('a selector with %s gets the problem the map form gets, at that selector', (_name, glob) => {
		const [problem] = problemsOf({ ...validTest(), select: { glob } });
		expect(problem).toStartWith('select.glob');
		expect(problemsOf({ ...validTest(), select: [{ id: 'a', glob }] })).toEqual([
			problem!.replace('select.glob', 'select.0.glob')
		]);
	});

	test('a map with a param that is no text is still rejected at that filter', () => {
		expect(problemsOf({ ...validTest(), select: { glob: 3 } })).toEqual([
			'select.glob: Expected text or a nonempty list of text'
		]);
	});

	test('every problem of every selector is reported, each at its selector', () => {
		const select = [
			{ id: 'Bad', glob: 'src/**' },
			{ id: 'b' },
			{ id: 'c', glob: 'x', owner: 'me' }
		];
		expect(problemsOf({ ...validTest(), select })).toEqual([
			'select.0.id: Expected a lowercase kebab-case id',
			'select.1: Requires glob, grep, count, or decide',
			'select.2.owner: Unknown field'
		]);
	});

	test('invalid regular expressions and leading ! globs are rejected at the selector that holds them', () => {
		const select = [
			{ id: 'a', glob: 'src/**', grep: '(' },
			{ id: 'b', glob: ['src/**', '!src/gen/**'], grep: ['ok', '[a'] }
		];
		expect(problemsOf({ ...validTest(), select })).toEqual([
			'select.0.grep: Invalid regular expression',
			'select.1.glob.1: Globs cannot start with "!"; exclude with an extglob like "!(pattern)"',
			'select.1.grep.1: Invalid regular expression'
		]);
	});

	test('rule problems of the selectors are reported with the other rule problems of the Test', () => {
		const value = {
			...validTest(),
			select: [...SELECTORS, { id: 'content', grep: ')' }],
			assert: [ASSERTION, ASSERTION]
		};
		expect(problemsOf(value)).toEqual([
			'assert.1.id: Duplicate assertion id',
			'select.2.grep: Invalid regular expression',
			'select.2.id: Duplicate selector id'
		]);
	});
});

/** validTest with its one assertion counting `count` instead of grepping, judged on `each`. */
const withCount = (count: unknown, each = 'file'): Record<string, unknown> =>
	withAssertion({ grep: undefined, each, count });

describe('validateTest count', () => {
	test('a count with every unit and bound is accepted and kept as written', () => {
		const count = {
			lines: { min: 20, max: 200 },
			words: { exactly: 3 },
			chars: { max: 0 },
			mentions: { word: ['foo', 'bar'], min: 0, max: 3 }
		};
		expect(validateTest(withCount(count)).assert[0]!.count).toStrictEqual(count);
	});

	test.each<[string, Record<string, unknown>]>([
		['a word', { word: 'TODO', max: 3 }],
		['a list of words', { word: ['foo', 'bar'], max: 0 }],
		['a pattern', { pattern: '\\b(\\w+)\\s+\\1\\b', max: 0 }],
		['a list of patterns', { pattern: ['TODO', 'FIXME'], exactly: 1 }]
	])('mentions of %s are accepted', (_name, mentions) => {
		expect(validateTest(withCount({ mentions })).assert[0]!.count).toStrictEqual({ mentions });
	});

	test('an assertion without a count loads with no count field', () => {
		expect(validateTest(validTest()).assert[0]).not.toHaveProperty('count');
	});

	test('words, chars, and mentions are accepted on an assertion judged line by line, the default', () => {
		const value = withAssertion({
			grep: undefined,
			each: undefined,
			count: { words: { max: 5 }, chars: { max: 120 }, mentions: { word: 'you', max: 0 } }
		});
		expect(validateTest(value).assert[0]!.each).toBe('line');
	});

	test.each<[string, unknown, string[]]>([
		['an empty map', {}, ['assert.0.count: Requires lines, words, chars, or mentions']],
		[
			'an unknown unit',
			{ sentences: { max: 3 } },
			[
				'assert.0.count.sentences: Unknown field',
				'assert.0.count: Requires lines, words, chars, or mentions'
			]
		],
		['text', 'lines', ['assert.0.count: Invalid input: expected object, received string']],
		[
			'a unit with no bound',
			{ lines: {} },
			['assert.0.count.lines: Requires min, max, or exactly']
		],
		[
			'an unknown bound',
			{ lines: { most: 3 } },
			[
				'assert.0.count.lines.most: Unknown field',
				'assert.0.count.lines: Requires min, max, or exactly'
			]
		],
		[
			'a negative bound',
			{ lines: { max: -1 } },
			['assert.0.count.lines.max: Expected a whole number from 0 to 9007199254740991']
		],
		[
			'a fraction',
			{ words: { min: 1.5 } },
			['assert.0.count.words.min: Expected a whole number from 0 to 9007199254740991']
		],
		[
			'a bound as text',
			{ chars: { exactly: '3' } },
			['assert.0.count.chars.exactly: Expected a whole number from 0 to 9007199254740991']
		],
		[
			'exactly with min',
			{ lines: { exactly: 3, min: 1 } },
			['assert.0.count.lines.exactly: Must not be combined with min or max']
		],
		[
			'exactly with max',
			{ words: { exactly: 3, max: 5 } },
			['assert.0.count.words.exactly: Must not be combined with min or max']
		],
		[
			'min above max',
			{ chars: { min: 5, max: 4 } },
			['assert.0.count.chars.min: Must not exceed max (4)']
		],
		[
			'mentions without word or pattern',
			{ mentions: { max: 1 } },
			['assert.0.count.mentions: Requires word or pattern, not both']
		],
		[
			'mentions with both word and pattern',
			{ mentions: { word: 'a', pattern: 'b', max: 1 } },
			['assert.0.count.mentions: Requires word or pattern, not both']
		],
		[
			'mentions with no bound',
			{ mentions: { word: 'TODO' } },
			['assert.0.count.mentions: Requires min, max, or exactly']
		],
		[
			'mentions of a blank word',
			{ mentions: { word: ' ', max: 0 } },
			['assert.0.count.mentions.word: Must not be blank']
		],
		[
			'mentions of an empty list',
			{ mentions: { word: [], max: 0 } },
			['assert.0.count.mentions.word: Too small: expected array to have >=1 items']
		],
		[
			'mentions of an invalid pattern',
			{ mentions: { pattern: ['ok', '(unclosed'], max: 0 } },
			['assert.0.count.mentions.pattern.1: Invalid regular expression']
		]
	])('a count with %s is rejected', (_name, count, problems) => {
		expect(problemsOf(withCount(count))).toEqual(problems);
	});

	test.each<[string, number]>([
		['above the largest safe integer', Number.MAX_SAFE_INTEGER + 2],
		['far above it', 1e300],
		['infinite', Infinity]
	])('a bound %s is rejected, naming the range a bound takes', (_name, max) => {
		expect(problemsOf(withCount({ lines: { max } }))).toEqual([
			'assert.0.count.lines.max: Expected a whole number from 0 to 9007199254740991'
		]);
	});

	test('a bound at the largest safe integer is accepted', () => {
		const count = { words: { max: Number.MAX_SAFE_INTEGER } };
		expect(validateTest(withCount(count)).assert[0]!.count).toStrictEqual(count);
	});

	test('a grep beside a count is rejected, naming count.mentions', () => {
		expect(problemsOf(withAssertion({ count: { words: { max: 5 } } }))).toEqual([
			'assert.0.grep: Not allowed with count, which judges without the model; count a pattern with count.mentions'
		]);
	});

	test.each<[string, string | undefined]>([
		['the default', undefined],
		['each: line', 'line']
	])(
		'count.lines on an assertion judged line by line (%s) is rejected, naming each: file',
		(_name, each) => {
			expect(
				problemsOf(withAssertion({ grep: undefined, each, count: { lines: { max: 1 } } }))
			).toEqual([
				'assert.0.count.lines: Not allowed with each: line, where every input is one line; set each: file'
			]);
		}
	);

	test('count.lines with each: file is accepted', () => {
		expect(validateTest(withCount({ lines: { max: 1 } }, 'file')).assert[0]!.each).toBe('file');
	});

	test('a count in a select map or in a selector is accepted, alone or beside other filters', () => {
		const count = { lines: { min: 300 } };
		expect(validateTest({ ...validTest(), select: { count } }).select).toStrictEqual({ count });
		const selectors = [
			{ id: 'long', glob: 'docs/**', grep: 'TODO', count, decide: 'Is it a guide?' },
			{ id: 'todos', count: { mentions: { word: 'TODO', min: 1 } } }
		];
		expect(validateTest({ ...validTest(), select: selectors }).select).toStrictEqual(selectors);
	});

	test('a count in select takes count.lines and a grep beside it, since select sees the whole content', () => {
		const select = { grep: 'TODO', count: { lines: { max: 10 } } };
		expect(validateTest({ ...validTest(), select }).select).toStrictEqual(select);
	});

	test('a count in select is checked like one on an assertion, at its path', () => {
		expect(
			problemsOf({ ...validTest(), select: [{ id: 'a', count: { lines: { min: 2, max: 1 } } }] })
		).toEqual(['select.0.count.lines.min: Must not exceed max (1)']);
		expect(
			problemsOf({
				...validTest(),
				select: [{ id: 'b', count: { mentions: { pattern: '[', max: 0 } } }]
			})
		).toEqual(['select.0.count.mentions.pattern: Invalid regular expression']);
		expect(
			problemsOf({
				...validTest(),
				select: { count: { mentions: { pattern: ['a', '('], max: 0 } } }
			})
		).toEqual(['select.count.mentions.pattern.1: Invalid regular expression']);
	});
});
