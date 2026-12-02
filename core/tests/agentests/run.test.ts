import { describe, expect, spyOn, test } from 'bun:test';
import { StubAgentests } from '../helpers/agentests.ts';
import { stubEngines } from '../helpers/engines.ts';
import { testFolder, toYaml, validConfig, validTest } from '../helpers/fixtures.ts';
import { git, inTempRepo } from '../helpers/git.ts';
import { writeFiles } from '../helpers/temp.ts';
import type { AgentTestFindingOutcome, AgentTestResult } from '../../src/assert/types.ts';
import type { AgentTestScope } from '../../src/scope/types.ts';

/** Each result as its Test id and the paths of its findings, in order. */
const summarize = (results: AgentTestResult[]): { id: string; paths: string[] }[] =>
	results.map(({ test, findings }) => ({
		id: test.id,
		paths: findings.map(({ source }) => source.path)
	}));

/** A decide stub failing every source that reaches it, as grep-matched sources do. */
const FAILING = { decide: async () => 0 };

const noTodo = validTest();
const noFixme = validTest({
	id: 'no-fixme',
	title: 'No FIXME',
	assert: [
		{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME', each: 'file' }
	]
});

/** Two Tests and two sources, each failing one of them. */
const twoTests = {
	...testFolder(noTodo),
	...testFolder(noFixme),
	'src/todo.ts': '// TODO',
	'src/fixme.ts': '// FIXME'
};

describe('Agentests.run', () => {
	test('returns one result per Test, sorted by Test folder name, with its findings', async () => {
		await inTempRepo(twoTests, async () => {
			const results = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(results.map(({ test }) => test)).toEqual([noFixme, noTodo]);
			expect(summarize(results)).toEqual([
				{ id: 'no-fixme', paths: ['src/fixme.ts'] },
				{ id: 'no-todo', paths: ['src/todo.ts'] }
			]);
		});
	});

	test.each<[string, number, boolean, AgentTestFindingOutcome[]]>([
		['a failing finding fails it', 0, true, ['fail']],
		['a warning alone does not fail it', 0.5, false, ['warn']],
		['a clear source gives no finding', 1, false, []]
	])('each result says whether the Test failed: %s', async (_, score, failed, outcomes) => {
		await inTempRepo({ ...testFolder(noTodo), 'src/todo.ts': '// TODO' }, async () => {
			const [result] = await new StubAgentests(validConfig(), {
				decide: async () => score
			}).run({ kind: 'all' });
			expect(result!.failed).toBe(failed);
			expect(result!.findings.map(({ outcome }) => outcome)).toEqual(outcomes);
		});
	});

	test("each Test's own thresholds judge its findings", async () => {
		const strict = validTest({ id: 'strict', thresholds: { warn: 0.1, fail: 0.5 } });
		const lenient = validTest({ id: 'lenient', thresholds: { warn: 0.6, fail: 0.9 } });
		const files = { ...testFolder(strict), ...testFolder(lenient), 'src/todo.ts': '// TODO' };
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), { decide: async () => 0.5 }).run({
				kind: 'all'
			});
			expect(
				results.map(({ test, failed, findings }) => ({
					id: test.id,
					failed,
					outcomes: findings.map(({ outcome }) => outcome)
				}))
			).toEqual([
				{ id: 'lenient', failed: false, outcomes: [] },
				{ id: 'strict', failed: true, outcomes: ['fail'] }
			]);
		});
	});

	test('runs only the Test named by id', async () => {
		await inTempRepo(twoTests, async () => {
			const results = await new StubAgentests(validConfig(), FAILING).run(
				{ kind: 'all' },
				'no-fixme'
			);
			expect(summarize(results)).toEqual([{ id: 'no-fixme', paths: ['src/fixme.ts'] }]);
		});
	});

	test('throws on an unknown id', async () => {
		await inTempRepo(twoTests, async () => {
			const run = new StubAgentests(validConfig()).run({ kind: 'all' }, 'missing');
			await expect(run).rejects.toThrow('Unknown test: missing');
		});
	});

	test('throws one error listing every invalid test.yaml', async () => {
		const files = {
			...testFolder(noTodo),
			'.agents/tests/broken/test.yaml': toYaml({ version: 1, id: 'broken' }),
			'.agents/tests/mismatch/test.yaml': toYaml(validTest({ id: 'other' }))
		};
		await inTempRepo(files, async () => {
			const run = new StubAgentests(validConfig()).run({ kind: 'all' });
			await expect(run).rejects.toThrow('2 of 3 test(s) invalid:');
			const error = await run.catch((caught: Error) => caught.message);
			expect(error).toContain('.agents/tests/broken/test.yaml');
			expect(error).toContain('.agents/tests/mismatch/test.yaml');
			expect(error).not.toContain('.agents/tests/no-todo/test.yaml');
		});
	});

	test('drives a select decide and an assert decide entirely through the stubs', async () => {
		const select = 'Is it kept?';
		const assert = 'Is it good?';
		const definition = validTest({
			select: { decide: select },
			assert: [{ id: 'is-good', description: assert, error: 'Make it good.', each: 'file' }]
		});
		const { engines, calls } = stubEngines({
			decide: (input, criteria) =>
				criteria === select ? Number(input.includes('keep')) : Number(input.includes('good'))
		});
		const files = {
			...testFolder(definition),
			'a.ts': 'keep bad',
			'b.ts': 'keep good',
			'c.ts': 'skip'
		};
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(summarize(results)).toEqual([{ id: 'no-todo', paths: ['a.ts'] }]);
		});
		const inputs = (criteria: string): string[] =>
			calls.filter((call) => call.criteria === criteria).map(({ input }) => input);
		expect(calls.every(({ engine }) => engine === 'decide')).toBe(true);
		expect(inputs(select).sort()).toEqual(['keep bad', 'keep good', 'skip']);
		expect(inputs(assert).sort()).toEqual(['keep bad', 'keep good']);
	});

	test.each([
		['all', { kind: 'all' }, ['src/committed.ts', 'src/staged.ts']],
		['staged', { kind: 'staged' }, ['src/staged.ts']]
	] as [string, AgentTestScope, string[]][])(
		'limits the sources to the %s scope',
		async (_, scope, paths) => {
			const files = { ...testFolder(noTodo), 'src/committed.ts': '// TODO', 'src/staged.ts': '' };
			await inTempRepo(files, async (dir) => {
				writeFiles(dir, { 'src/staged.ts': '// TODO' });
				git(dir, 'add', 'src/staged.ts');
				const results = await new StubAgentests(validConfig(), FAILING).run(scope);
				expect(summarize(results)).toEqual([{ id: 'no-todo', paths }]);
			});
		}
	);

	test.each([
		['the default ignore', validConfig(), ['src/a.ts']],
		['an empty ignore', validConfig({ ignore: [] }), ['.agents/helper.ts', 'src/a.ts']]
	])('takes files under .agents as sources only without %s', async (_, config, paths) => {
		const definition = validTest({ select: { glob: '**/*.ts' } });
		const files = {
			...testFolder(definition),
			'.agents/helper.ts': '// TODO',
			'src/a.ts': '// TODO'
		};
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(config, FAILING).run({ kind: 'all' });
			expect(summarize(results)).toEqual([{ id: 'no-todo', paths }]);
		});
	});
});

/** A Test with a TODO and a FIXME assertion whose gate fails a source only when both reach `level`. */
const gated = (level: 'fail' | 'warn') =>
	validTest({
		id: 'gated',
		gate: [{ [level]: ['no-todo', 'no-fixme'] }],
		assert: [
			...validTest().assert,
			{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME', each: 'file' }
		]
	});

describe('Agentests.run with a gate', () => {
	test.each<[string, 'fail' | 'warn', number, Record<string, string>, boolean, string[][]]>([
		[
			'a failure on a source that does not meet the gate passes the Test, reported as a warning',
			'fail',
			0,
			{ 'src/a.ts': '// TODO' },
			false,
			[['src/a.ts', 'no-todo', 'warn']]
		],
		[
			'a source meeting the gate fails the Test',
			'fail',
			0,
			{ 'src/a.ts': '// TODO', 'src/b.ts': '// TODO FIXME' },
			true,
			[
				['src/a.ts', 'no-todo', 'warn'],
				['src/b.ts', 'no-todo', 'fail'],
				['src/b.ts', 'no-fixme', 'fail']
			]
		],
		[
			'two failures on two sources do not meet a gate judged per source',
			'fail',
			0,
			{ 'src/a.ts': '// TODO', 'src/b.ts': '// FIXME' },
			false,
			[
				['src/a.ts', 'no-todo', 'warn'],
				['src/b.ts', 'no-fixme', 'warn']
			]
		],
		[
			'warnings meeting a gate of warnings fail the Test, reported as failures',
			'warn',
			0.5,
			{ 'src/a.ts': '// TODO FIXME' },
			true,
			[
				['src/a.ts', 'no-todo', 'fail'],
				['src/a.ts', 'no-fixme', 'fail']
			]
		]
	])('%s', async (_, level, score, sources, failed, findings) => {
		await inTempRepo({ ...testFolder(gated(level)), ...sources }, async () => {
			const [result] = await new StubAgentests(validConfig(), {
				decide: async () => score
			}).run({ kind: 'all' });
			expect(result!.failed).toBe(failed);
			expect(
				result!.findings.map(({ source, assertion, outcome }) => [
					source.path,
					assertion.id,
					outcome
				])
			).toEqual(findings);
		});
	});
});

/** `no-todo` in test.yaml text with no `each`, so the loader gives its assertion the default, line. */
const DEFAULT_EACH = `version: 1
id: no-todo
title: No TODO
description: Source files hold no TODO comments.
select:
  glob: 'src/**/*.ts'
assert:
  - id: no-todo
    description: The line holds no TODO.
    error: Remove the TODO.
    grep: TODO
`;

/** A source of four lines, two of them holding TODO, with a blank line between. */
const FOUR_LINES = 'const a = 1; // TODO\n\nconst b = 2;\nconst c = 3; // TODO\n';

describe('Agentests.run with each', () => {
	test('a test.yaml without each judges line by line: only the lines grep matches reach decide, and the source gets one finding', async () => {
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const files = { '.agents/tests/no-todo/test.yaml': DEFAULT_EACH, 'src/a.ts': FOUR_LINES };
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(result!.test.assert[0]!.each).toBe('line');
			expect(result!.failed).toBe(true);
			expect(result!.findings.map(({ source, outcome }) => [source.path, outcome])).toEqual([
				['src/a.ts', 'fail']
			]);
		});
		expect(calls.map(({ input }) => input)).toEqual([
			'const a = 1; // TODO',
			'const c = 3; // TODO'
		]);
	});

	test('each: file sends the whole source to decide once, as before', async () => {
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const files = {
			'.agents/tests/no-todo/test.yaml': `${DEFAULT_EACH}    each: file\n`,
			'src/a.ts': FOUR_LINES
		};
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(result!.findings.map(({ source }) => source.path)).toEqual(['src/a.ts']);
		});
		expect(calls.map(({ input }) => input)).toEqual([FOUR_LINES]);
	});

	test('a select decide still sees the whole source when the assertion judges line by line', async () => {
		const select = 'Is it production code?';
		const { engines, calls } = stubEngines({ decide: () => 1 });
		const definition = validTest({
			select: { glob: 'src/**/*.ts', decide: select },
			assert: [{ ...validTest().assert[0]!, each: 'line' }]
		});
		await inTempRepo({ ...testFolder(definition), 'src/a.ts': FOUR_LINES }, async () => {
			await new StubAgentests(validConfig(), { decide: engines.decide }).run({ kind: 'all' });
		});
		const inputs = (criteria: string): string[] =>
			calls.filter((call) => call.criteria === criteria).map(({ input }) => input);
		expect(inputs(select)).toEqual([FOUR_LINES]);
		expect(inputs('The file holds no TODO.')).toEqual([
			'const a = 1; // TODO',
			'const c = 3; // TODO'
		]);
	});

	test('a gate is judged per source over the assertion outcomes its lines give: two failing lines of one source meet a gate naming both assertions', async () => {
		const lineGated = validTest({
			gate: [{ fail: ['no-todo', 'no-fixme'] }],
			assert: [
				{ ...validTest().assert[0]!, each: 'line' },
				{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME', each: 'line' }
			]
		});
		const files = {
			...testFolder(lineGated),
			'src/a.ts': '// TODO\nok\n// FIXME\n',
			'src/b.ts': '// TODO\n'
		};
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(result!.failed).toBe(true);
			expect(
				result!.findings.map(({ source, assertion, outcome }) => [
					source.path,
					assertion.id,
					outcome
				])
			).toEqual([
				['src/a.ts', 'no-todo', 'fail'],
				['src/a.ts', 'no-fixme', 'fail'],
				['src/b.ts', 'no-todo', 'warn']
			]);
		});
	});

	test('a warning line under the default thresholds warns the source without failing the Test', async () => {
		const scores: Record<string, number> = { '// TODO soon': 0.5, '// TODO now': 1 };
		const definition = validTest({ assert: [{ ...validTest().assert[0]!, each: 'line' }] });
		await inTempRepo(
			{ ...testFolder(definition), 'src/a.ts': '// TODO soon\n// TODO now\n' },
			async () => {
				const [result] = await new StubAgentests(validConfig(), {
					decide: async (input) => scores[input] ?? 0
				}).run({ kind: 'all' });
				expect(result!.failed).toBe(false);
				expect(result!.findings.map(({ outcome }) => outcome)).toEqual(['warn']);
			}
		);
	});

	test('a finding judged line by line carries each failing line with its number and quote, settled by the gate with its finding', async () => {
		const lineGated = validTest({
			gate: [{ fail: ['no-todo', 'no-fixme'] }],
			assert: [
				{ ...validTest().assert[0]!, each: 'line' },
				{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME', each: 'line' }
			]
		});
		const files = {
			...testFolder(lineGated),
			'src/a.ts': '// TODO one\r\nok\r\n\r\n// FIXME\r\n// TODO two\r\n',
			'src/b.ts': 'ok\n// TODO\n'
		};
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(result!.failed).toBe(true);
			expect(
				result!.findings.flatMap(({ source, assertion, lines }) =>
					lines.map(({ line, quote, outcome }) =>
						[`${source.path}:${line}`, assertion.id, outcome, quote].join(' ')
					)
				)
			).toEqual([
				'src/a.ts:1 no-todo fail // TODO one',
				'src/a.ts:5 no-todo fail // TODO two',
				'src/a.ts:4 no-fixme fail // FIXME',
				'src/b.ts:2 no-todo warn // TODO'
			]);
		});
	});
});

/** `brand-voice` in test.yaml text with the two selectors of the issue, judging whole files. */
const SEVERAL_SELECTORS = `version: 1
id: brand-voice
title: Brand voice
description: Customer-facing copy promises no result.
select:
  - id: content
    glob: 'content/**/*.md'
  - id: emails
    glob: 'emails/**/*.md'
assert:
  - id: no-guarantees
    description: The text makes no promise of a result.
    error: Describe the typical result, or link the terms.
    grep: '[Gg]uarantee'
    each: file
`;

/** The same Test with its select written as one map of filters, a list of globs. */
const ONE_MAP = SEVERAL_SELECTORS.replace(
	"  - id: content\n    glob: 'content/**/*.md'\n  - id: emails\n    glob: 'emails/**/*.md'\n",
	"  glob: ['content/**/*.md', 'emails/**/*.md']\n"
);

/** Copy under both selectors and outside them, each file holding a guarantee. */
const COPY = {
	'content/pricing.md': 'Guaranteed results.',
	'docs/notes.md': 'Guaranteed results.',
	'emails/launch.md': 'Guaranteed results.'
};

describe('Agentests.run with several selectors', () => {
	test('inspects the sources either selector selects, carrying each selector id on the loaded Test', async () => {
		const files = { '.agents/tests/brand-voice/test.yaml': SEVERAL_SELECTORS, ...COPY };
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(results[0]!.test.select).toEqual([
				{ id: 'content', glob: 'content/**/*.md' },
				{ id: 'emails', glob: 'emails/**/*.md' }
			]);
			expect(summarize(results)).toEqual([
				{ id: 'brand-voice', paths: ['content/pricing.md', 'emails/launch.md'] }
			]);
		});
	});

	test('two selectors and the one map of globs they replace make the same findings and model calls', async () => {
		const runWith = async (yaml: string) => {
			const { engines, calls } = stubEngines({ decide: () => 0 });
			const files = { '.agents/tests/brand-voice/test.yaml': yaml, ...COPY };
			const results = await inTempRepo(files, () =>
				new StubAgentests(validConfig(), { decide: engines.decide }).run({ kind: 'all' })
			);
			return { findings: summarize(results), calls };
		};
		const several = await runWith(SEVERAL_SELECTORS);
		const map = await runWith(ONE_MAP);
		expect(several.findings).toEqual(map.findings);
		expect(several.calls).toEqual(map.calls);
		expect(several.calls).toHaveLength(2);
	});

	test('a source two selectors select gets one finding and one model call per assertion', async () => {
		const overlapping = SEVERAL_SELECTORS.replace(
			'select:\n',
			"select:\n  - id: launch\n    glob: 'emails/launch.md'\n"
		);
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const files = { '.agents/tests/brand-voice/test.yaml': overlapping, ...COPY };
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(summarize(results)).toEqual([
				{ id: 'brand-voice', paths: ['content/pricing.md', 'emails/launch.md'] }
			]);
		});
		expect(calls).toHaveLength(2);
	});

	test('a select decide in each of two selectors is asked only of the sources their globs keep, and stops at the first that selects', async () => {
		const definition = validTest({
			select: [
				{ id: 'services', glob: 'src/**', decide: 'Is it a service?' },
				{ id: 'scripts', glob: ['src/**', 'scripts/**'], decide: 'Is it a script?' }
			],
			assert: [{ id: 'is-good', description: 'Is it good?', error: 'Fix.', each: 'file' }]
		});
		const { engines, calls } = stubEngines({
			decide: (input, criteria) =>
				criteria === 'Is it a service?' ? Number(input === 'service') : Number(input !== 'bad')
		});
		const files = {
			...testFolder(definition),
			'docs/a.md': 'doc',
			'scripts/b.ts': 'script',
			'src/c.ts': 'service',
			'src/d.ts': 'tool'
		};
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(results[0]!.findings).toEqual([]);
		});
		const asked = (criteria: string): string[] =>
			calls
				.filter((call) => call.criteria === criteria)
				.map(({ input }) => input)
				.sort();
		expect(asked('Is it a service?')).toEqual(['service', 'tool']);
		expect(asked('Is it a script?')).toEqual(['script', 'tool']);
		expect(asked('Is it good?')).toEqual(['script', 'service', 'tool']);
	});
});

describe('Agentests.run with count', () => {
	/** A Test judged by counts alone: at most three lines per file, and no line over ten characters. */
	const sized = validTest({
		id: 'sized',
		title: 'Sized',
		select: { glob: 'docs/**' },
		assert: [
			{
				id: 'short-file',
				description: 'A file holds at most three lines.',
				error: 'Split the file.',
				each: 'file',
				count: { lines: { max: 3 } }
			},
			{
				id: 'short-lines',
				description: 'No line is longer than ten characters.',
				error: 'Wrap the line.',
				each: 'line',
				count: { chars: { max: 10 } }
			}
		]
	});

	const docs = {
		'docs/ok.md': 'one\ntwo\n',
		'docs/long.md': 'one\ntwo\nthree\nfour\n',
		'docs/wide.md': 'a line far too wide\n'
	};

	test('a Test of counts alone fails with no model call: decide is not stubbed and never reached', async () => {
		await inTempRepo({ ...testFolder(sized), ...docs }, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.failed).toBe(true);
			expect(
				result!.findings.map(({ source, assertion, outcome }) => [
					source.path,
					assertion.id,
					outcome
				])
			).toEqual([
				['docs/long.md', 'short-file', 'fail'],
				['docs/wide.md', 'short-lines', 'fail']
			]);
		});
	});

	test('a Test of counts alone passes with no model call when every bound holds', async () => {
		await inTempRepo({ ...testFolder(sized), 'docs/ok.md': 'one\ntwo\n' }, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.failed).toBe(false);
			expect(result!.findings).toEqual([]);
		});
	});

	test('a count failure is an assertion failure to the gate: below the gate it is reported as a warning', async () => {
		const gated = validTest({
			...sized,
			gate: [{ fail: ['short-file', 'short-lines'] }]
		});
		await inTempRepo({ ...testFolder(gated), ...docs }, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.failed).toBe(false);
			expect(result!.findings.map(({ outcome }) => outcome)).toEqual(['warn', 'warn']);
		});
	});

	test('a gate count of failing assertions counts count failures beside model failures', async () => {
		const mixed = validTest({
			...sized,
			gate: [{ count: { fail: 2 } }],
			assert: [
				sized.assert[0]!,
				{ id: 'no-todo', description: 'No TODO.', error: 'Remove it.', grep: 'TODO', each: 'file' }
			]
		});
		const files = { 'docs/a.md': '1\n2\n3\n4 TODO\n', 'docs/b.md': '1\n2\n3\n4\n' };
		await inTempRepo({ ...testFolder(mixed), ...files }, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(result!.failed).toBe(true);
			expect(
				result!.findings.map(({ source, assertion, outcome }) => [
					source.path,
					assertion.id,
					outcome
				])
			).toEqual([
				['docs/a.md', 'short-file', 'fail'],
				['docs/a.md', 'no-todo', 'fail'],
				['docs/b.md', 'short-file', 'warn']
			]);
		});
	});

	test('a count in select keeps only the sources whose whole content keeps it', async () => {
		const selected = validTest({
			select: { glob: 'docs/**', count: { lines: { min: 3 } } },
			assert: [sized.assert[1]!]
		});
		const files = {
			'docs/short.md': 'a line far too wide\n',
			'docs/long.md': 'a line far too wide\nb\nc\n'
		};
		await inTempRepo({ ...testFolder(selected), ...files }, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.findings.map(({ source }) => source.path)).toEqual(['docs/long.md']);
		});
	});
});

describe('Agentests.run with an ignore marker', () => {
	/** A source failing both `no-todo` and `no-fixme`, holding the marker of `no-todo`. */
	const MARKED = '// TODO and FIXME\n// ignore-agentests-no-todo\n';

	test('a source holding the marker of a Test makes no model call and gets no finding for that Test, and the other Test judges it as before', async () => {
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const files = { ...twoTests, 'src/marked.ts': MARKED };
		await inTempRepo(files, async () => {
			const results = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(results.map(({ failed }) => failed)).toEqual([true, true]);
			expect(summarize(results)).toEqual([
				{ id: 'no-fixme', paths: ['src/fixme.ts', 'src/marked.ts'] },
				{ id: 'no-todo', paths: ['src/todo.ts'] }
			]);
		});
		const asked = (criteria: string): string[] =>
			calls.filter((call) => call.criteria === criteria).map(({ input }) => input);
		expect(asked(noFixme.assert[0]!.description)).toEqual(['// FIXME', MARKED]);
		expect(asked(noTodo.assert[0]!.description)).toEqual(['// TODO']);
	});

	test('a Test whose only failing source holds its marker passes', async () => {
		await inTempRepo({ ...testFolder(noTodo), 'src/todo.ts': MARKED }, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.failed).toBe(false);
			expect(result!.findings).toEqual([]);
		});
	});

	test('judging line by line, no line of a source holding the marker reaches the model', async () => {
		const files = {
			'.agents/tests/no-todo/test.yaml': DEFAULT_EACH,
			'src/a.ts': `${FOUR_LINES}// ignore-agentests-no-todo\n`,
			'src/b.ts': FOUR_LINES
		};
		const { engines, calls } = stubEngines({ decide: () => 0 });
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: engines.decide }).run({
				kind: 'all'
			});
			expect(result!.findings.map(({ source }) => source.path)).toEqual(['src/b.ts']);
		});
		expect(calls.map(({ input }) => input)).toEqual([
			'const a = 1; // TODO',
			'const c = 3; // TODO'
		]);
	});

	test('a source holding the marker of a Test of counts gets no finding', async () => {
		const sized = validTest({
			id: 'sized',
			select: { glob: 'docs/**' },
			assert: [
				{
					id: 'short-file',
					description: 'A file holds at most one line.',
					error: 'Split the file.',
					each: 'file',
					count: { lines: { max: 1 } }
				},
				{
					id: 'short-lines',
					description: 'No line is longer than ten characters.',
					error: 'Wrap the line.',
					each: 'line',
					count: { chars: { max: 10 } }
				}
			]
		});
		const files = {
			...testFolder(sized),
			'docs/long.md': 'a line far too wide\nb\n',
			'docs/marked.md': 'a line far too wide\n<!-- ignore-agentests-sized -->\n'
		};
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig()).run({ kind: 'all' });
			expect(result!.findings.map(({ source, assertion }) => [source.path, assertion.id])).toEqual([
				['docs/long.md', 'short-file'],
				['docs/long.md', 'short-lines']
			]);
		});
	});

	test('a source holding the marker of a gated Test does not meet its gate', async () => {
		const files = {
			...testFolder(gated('fail')),
			'src/a.ts': '// TODO FIXME\n// ignore-agentests-gated\n',
			'src/b.ts': '// TODO'
		};
		await inTempRepo(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
			expect(result!.failed).toBe(false);
			expect(
				result!.findings.map(({ source, assertion, outcome }) => [
					source.path,
					assertion.id,
					outcome
				])
			).toEqual([['src/b.ts', 'no-todo', 'warn']]);
		});
	});
});

describe('Agentests.run progress lines', () => {
	/** A gated Test over three sources: one meets the gate, one does not, one holds the marker. */
	const files = {
		...testFolder(gated('fail')),
		'src/a.ts': '// TODO FIXME\n',
		'src/b.ts': '// TODO\n',
		'src/c.ts': '// TODO\n// ignore-agentests-gated\n'
	};

	/** The lines each stage gives, before the failures, which come as each source and assertion finishes. */
	const BEFORE = [
		'Scoping all sources',
		'4 source(s) in scope',
		'Test gated',
		'Selecting among 4 source(s)',
		'src/a.ts has been selected',
		'src/b.ts has been selected',
		'src/c.ts has been ignored by ignore-agentests-gated',
		'2 of 4 source(s) selected',
		'Asserting 2 source(s) against 2 assertion(s)'
	];

	/** The lines after the failures: the assert count, then the gate's line. */
	const AFTER = [
		'2 of 2 source(s) failed, 0 more only warned',
		'The gate fails 1 of 2 source(s) with findings'
	];

	/** The failures, in no fixed order. */
	const FAILURES = [
		'src/a.ts has failed no-todo',
		'src/a.ts has failed no-fixme',
		'src/b.ts has failed no-todo'
	];

	test('gives each stage’s lines to the log listener only, and prints nothing itself, with or without one', async () => {
		const print = spyOn(console, 'log');
		try {
			await inTempRepo(files, async () => {
				const lines: string[] = [];
				const silent = await new StubAgentests(validConfig(), FAILING).run({ kind: 'all' });
				const logged = await new StubAgentests(validConfig(), FAILING, (line) => {
					lines.push(line);
				}).run({ kind: 'all' });
				const outcomes = (results: AgentTestResult[]) =>
					results.map(({ failed, findings }) => ({
						failed,
						findings: findings.map(({ source, assertion, outcome }) => [
							source.path,
							assertion.id,
							outcome
						])
					}));
				expect(outcomes(logged)).toEqual(outcomes(silent));
				expect(outcomes(logged)).toEqual([
					{
						failed: true,
						findings: [
							['src/a.ts', 'no-todo', 'fail'],
							['src/a.ts', 'no-fixme', 'fail'],
							['src/b.ts', 'no-todo', 'warn']
						]
					}
				]);
				expect(lines.slice(0, BEFORE.length)).toEqual(BEFORE);
				expect(lines.slice(-AFTER.length)).toEqual(AFTER);
				expect(lines.slice(BEFORE.length, -AFTER.length).sort()).toEqual([...FAILURES].sort());
			});
			expect(print).not.toHaveBeenCalled();
		} finally {
			print.mockRestore();
		}
	});
});
