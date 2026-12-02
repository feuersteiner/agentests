import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, spyOn, test } from 'bun:test';
import { StubAgentests } from '../helpers/agentests.ts';
import { testFolder, validConfig, validTest } from '../helpers/fixtures.ts';
import { inTempDir } from '../helpers/temp.ts';
import type { AgentTestEvalResult, AgentTestOutcome } from '../../src/eval/types.ts';

/** An eval result with each finding reduced to its source path and assertion id. */
const summarize = ({ eval: definition, actual, matches, findings }: AgentTestEvalResult) => ({
	eval: definition,
	actual,
	matches,
	findings: findings.map(({ source, assertion }) => ({
		path: source.path,
		assertion: assertion.id
	}))
});

/** The Test `no-fixme`: selects the TypeScript files under `src/` and fails each one holding FIXME. */
const noFixme = validTest({
	id: 'no-fixme',
	title: 'No FIXME',
	assert: [
		{
			id: 'no-fixme',
			description: 'The file holds no FIXME.',
			error: 'Fix it.',
			grep: 'FIXME',
			each: 'file'
		}
	]
});

/** A decide stub failing every source that reaches it, as grep-matched sources do. */
const FAILING = { decide: async () => 0 };

const SELECT_QUESTION = 'Is it a service?';
const ASSERT_STATEMENT = 'The service logs its errors.';

/** A Test that selects with decide only and asserts without grep, so decide alone judges it. */
const decideTest = validTest({
	id: 'logs-errors',
	select: { glob: 'src/**/*.ts', decide: SELECT_QUESTION },
	assert: [
		{
			id: 'logs-errors',
			description: ASSERT_STATEMENT,
			error: 'Log the error.',
			each: 'file'
		}
	]
});

describe('Agentests.eval', () => {
	test('gives one result per Test with one entry per eval folder carrying the eval, actual, matches, and findings', async () => {
		const files = {
			...testFolder(validTest(), {
				clean: { expect: 'pass', files: { 'src/a.ts': 'ok' } },
				dirty: { expect: 'fail', files: { 'src/a.ts': '// TODO' } },
				wrong: { expect: 'pass', files: { 'src/b.ts': '// TODO' } }
			}),
			...testFolder(noFixme, { empty: { expect: 'skip', files: { 'docs/a.md': 'FIXME' } } })
		};
		await inTempDir(files, async () => {
			const results = await new StubAgentests(validConfig(), FAILING).eval();
			const byTest = Object.fromEntries(results.map((result) => [result.test.id, result]));
			expect(results).toHaveLength(2);
			expect(byTest['no-todo']!.test).toEqual(validTest());
			expect(byTest['no-fixme']!.test).toEqual(noFixme);
			const evals = (id: string) => byTest[id]!.evals.map(summarize);
			expect(evals('no-todo')).toEqual([
				{
					eval: { id: 'clean', root: '.agents/tests/no-todo/evals/clean', expect: 'pass' },
					actual: 'pass',
					matches: true,
					findings: []
				},
				{
					eval: { id: 'dirty', root: '.agents/tests/no-todo/evals/dirty', expect: 'fail' },
					actual: 'fail',
					matches: true,
					findings: [{ path: 'src/a.ts', assertion: 'no-todo' }]
				},
				{
					eval: { id: 'wrong', root: '.agents/tests/no-todo/evals/wrong', expect: 'pass' },
					actual: 'fail',
					matches: false,
					findings: [{ path: 'src/b.ts', assertion: 'no-todo' }]
				}
			]);
			expect(evals('no-fixme')).toEqual([
				{
					eval: { id: 'empty', root: '.agents/tests/no-fixme/evals/empty', expect: 'skip' },
					actual: 'skip',
					matches: true,
					findings: []
				}
			]);
		});
	});

	test('gives pass for an eval whose only findings are warnings, and keeps them in its findings', async () => {
		const files = testFolder(validTest(), {
			borderline: { expect: 'pass', files: { 'src/a.ts': '// TODO' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: async () => 0.5 }).eval();
			const [evalResult] = result!.evals;
			expect(evalResult!.actual).toBe('pass');
			expect(evalResult!.matches).toBe(true);
			expect(evalResult!.findings.map(({ source, outcome }) => [source.path, outcome])).toEqual([
				['src/a.ts', 'warn']
			]);
		});
	});

	test('gives its progress lines to the log listener only, and prints nothing itself, with or without one', async () => {
		const files = testFolder(validTest(), {
			borderline: { expect: 'pass', files: { 'src/a.ts': '// TODO' } },
			wrong: { expect: 'pass', files: { 'src/a.ts': 'ok', 'src/b.ts': '// TODO' } }
		});
		const print = spyOn(console, 'log');
		try {
			await inTempDir(files, async () => {
				const lines: string[] = [];
				const borderline = { decide: async () => 0.5 };
				const silent = await new StubAgentests(validConfig(), borderline).eval();
				const logged = await new StubAgentests(validConfig(), borderline, (line) => {
					lines.push(line);
				}).eval();
				const evals = (results: typeof silent) =>
					results.flatMap((result) => result.evals.map(summarize));
				expect(evals(logged)).toEqual(evals(silent));
				expect(lines).toEqual([
					'Test no-todo',
					'Eval borderline',
					'Scoping sources in .agents/tests/no-todo/evals/borderline',
					'3 source(s) in scope',
					'Selecting among 2 source(s)',
					'src/a.ts has been selected',
					'1 of 2 source(s) selected',
					'Asserting 1 source(s) against 1 assertion(s)',
					'src/a.ts has warned on no-todo',
					'0 of 1 source(s) failed, 1 more only warned',
					'✓ Expected pass, got pass, 1 warning(s)',
					'Eval wrong',
					'Scoping sources in .agents/tests/no-todo/evals/wrong',
					'4 source(s) in scope',
					'Selecting among 3 source(s)',
					'src/a.ts has been selected',
					'src/b.ts has been selected',
					'2 of 3 source(s) selected',
					'Asserting 2 source(s) against 1 assertion(s)',
					'src/b.ts has warned on no-todo',
					'0 of 2 source(s) failed, 1 more only warned',
					'✓ Expected pass, got pass, 1 warning(s)'
				]);
			});
			expect(print).not.toHaveBeenCalled();
		} finally {
			print.mockRestore();
		}
	});

	test("gives fail where the Test's own thresholds make the same score a failure", async () => {
		const strict = validTest({ thresholds: { warn: 0.1, fail: 0.5 } });
		const files = testFolder(strict, {
			borderline: { expect: 'fail', files: { 'src/a.ts': '// TODO' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: async () => 0.5 }).eval();
			const [evalResult] = result!.evals;
			expect(evalResult!.actual).toBe('fail');
			expect(evalResult!.findings.map(({ outcome }) => outcome)).toEqual(['fail']);
		});
	});

	test('gives fail for a failure score exactly on the fail threshold, loaded from test.yaml', async () => {
		const files = testFolder(validTest({ thresholds: { warn: 0.1, fail: 0.2 } }), {
			boundary: { expect: 'fail', files: { 'src/a.ts': '// TODO' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { decide: async () => 0.8 }).eval();
			const [evalResult] = result!.evals;
			expect(evalResult!.actual).toBe('fail');
			expect(evalResult!.matches).toBe(true);
			expect(evalResult!.findings.map(({ outcome }) => outcome)).toEqual(['fail']);
		});
	});

	test('gives an empty list of evals for a Test without an evals folder', async () => {
		await inTempDir(testFolder(validTest()), async () => {
			const results = await new StubAgentests(validConfig()).eval();
			expect(results).toEqual([{ test: validTest(), evals: [] }]);
		});
	});

	test('runs only the Test named by the id', async () => {
		const files = {
			...testFolder(validTest(), { clean: { expect: 'pass', files: { 'src/a.ts': 'ok' } } }),
			...testFolder(noFixme, { clean: { expect: 'pass', files: { 'src/a.ts': 'ok' } } })
		};
		await inTempDir(files, async () => {
			const results = await new StubAgentests(validConfig()).eval('no-fixme');
			expect(results.map((result) => result.test.id)).toEqual(['no-fixme']);
			expect(results[0]!.evals.map((result) => result.eval.id)).toEqual(['clean']);
		});
	});

	test('throws on an unknown id', async () => {
		await inTempDir(testFolder(validTest()), async () => {
			await expect(new StubAgentests(validConfig()).eval('missing')).rejects.toThrow(
				'Unknown test: missing'
			);
		});
	});

	test('throws one error listing an invalid eval.yaml', async () => {
		const files = {
			...testFolder(validTest(), {
				clean: { expect: 'pass', files: { 'src/a.ts': 'ok' } },
				broken: { expect: 'pass', files: {} }
			}),
			'.agents/tests/no-todo/evals/broken/eval.yaml': 'expect: maybe\n'
		};
		await inTempDir(files, async () => {
			const error = await new StubAgentests(validConfig()).eval().catch((thrown: Error) => thrown);
			expect(error).toBeInstanceOf(Error);
			const message = (error as Error).message;
			expect(message).toStartWith('1 of 2 eval(s) invalid:');
			expect(message).toContain('.agents/tests/no-todo/evals/broken/eval.yaml');
			expect(message).not.toContain('evals/clean');
		});
	});

	test('needs no Git repository', async () => {
		const files = testFolder(validTest(), {
			dirty: { expect: 'fail', files: { 'src/a.ts': '// TODO' } }
		});
		await inTempDir(files, async (dir) => {
			expect(existsSync(join(dir, '.git'))).toBe(false);
			const [result] = await new StubAgentests(validConfig(), FAILING).eval();
			expect(result!.evals.map(summarize)[0]!.actual).toBe('fail');
		});
	});

	const cases: { outcome: AgentTestOutcome; select: number; assert: number }[] = [
		{ outcome: 'skip', select: 0, assert: 1 },
		{ outcome: 'fail', select: 1, assert: 0 },
		{ outcome: 'pass', select: 1, assert: 1 }
	];
	for (const { outcome, select, assert } of cases)
		test(`gives ${outcome} for a Test using decide when select scores ${select} and assert scores ${assert}`, async () => {
			const files = testFolder(decideTest, {
				service: { expect: outcome, files: { 'src/service.ts': 'export const run = () => {};' } }
			});
			await inTempDir(files, async () => {
				const decide = async (_input: string, criteria: unknown) =>
					criteria === SELECT_QUESTION ? select : assert;
				const [result] = await new StubAgentests(validConfig(), { decide }).eval();
				const [evalResult] = result!.evals;
				expect(evalResult!.actual).toBe(outcome);
				expect(evalResult!.matches).toBe(true);
				expect(evalResult!.findings.map((finding) => finding.source.path)).toEqual(
					outcome === 'fail' ? ['src/service.ts'] : []
				);
			});
		});
});

describe('Agentests.eval with a gate', () => {
	/** `no-todo` with a FIXME assertion too, failing a source only when both fail. */
	const gated = validTest({
		gate: [{ fail: ['no-todo', 'no-fixme'] }],
		assert: [
			...validTest().assert,
			{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME', each: 'file' }
		]
	});

	test('gives fail only where a source meets the gate, and pass beside failures that do not', async () => {
		const files = testFolder(gated, {
			both: { expect: 'fail', files: { 'src/a.ts': '// TODO FIXME' } },
			one: { expect: 'pass', files: { 'src/a.ts': '// TODO' } },
			split: { expect: 'pass', files: { 'src/a.ts': '// TODO', 'src/b.ts': '// FIXME' } },
			none: { expect: 'skip', files: { 'README.md': 'TODO FIXME' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).eval();
			expect(
				result!.evals.map(({ eval: definition, actual, matches, findings }) => ({
					id: definition.id,
					actual,
					matches,
					outcomes: findings.map(({ outcome }) => outcome)
				}))
			).toEqual([
				{ id: 'both', actual: 'fail', matches: true, outcomes: ['fail', 'fail'] },
				{ id: 'none', actual: 'skip', matches: true, outcomes: [] },
				{ id: 'one', actual: 'pass', matches: true, outcomes: ['warn'] },
				{ id: 'split', actual: 'pass', matches: true, outcomes: ['warn', 'warn'] }
			]);
		});
	});
});

describe('Agentests.eval with each', () => {
	/** `no-todo` judging line by line: a line holding TODO fails only when decide says so. */
	const byLine = validTest({ assert: [{ ...validTest().assert[0]!, each: 'line' }] });

	test('judges each eval line by line: an eval fails on one failing TODO line and passes when none fails', async () => {
		const files = testFolder(byLine, {
			'comment-todo': {
				expect: 'fail',
				files: { 'src/a.ts': 'const label = "TODO list";\n\n// TODO: finish\n' }
			},
			'string-todo': { expect: 'pass', files: { 'src/a.ts': 'ok\nconst label = "TODO list";\n' } },
			blank: { expect: 'pass', files: { 'src/a.ts': '\n  \n' } }
		});
		const inputs: string[] = [];
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), {
				decide: async (input) => {
					inputs.push(input);
					return input.startsWith('//') ? 0 : 1;
				}
			}).eval();
			expect(
				result!.evals.map(({ eval: definition, actual, matches, findings }) => ({
					id: definition.id,
					actual,
					matches,
					findings: findings.length
				}))
			).toEqual([
				{ id: 'blank', actual: 'pass', matches: true, findings: 0 },
				{ id: 'comment-todo', actual: 'fail', matches: true, findings: 1 },
				{ id: 'string-todo', actual: 'pass', matches: true, findings: 0 }
			]);
		});
		expect(inputs.sort()).toEqual(
			['const label = "TODO list";', '// TODO: finish', 'const label = "TODO list";'].sort()
		);
	});
});

describe('Agentests.eval with several selectors', () => {
	/** `no-todo` selecting the TypeScript files under `src/` or the scripts under `scripts/`. */
	const twoSelectors = validTest({
		select: [
			{ id: 'sources', glob: 'src/**/*.ts' },
			{ id: 'scripts', glob: 'scripts/**/*.sh' }
		]
	});

	test('gives skip when no selector selects anything, and fail or pass on what either selects', async () => {
		const files = testFolder(twoSelectors, {
			docs: { expect: 'skip', files: { 'docs/a.md': '// TODO' } },
			script: { expect: 'fail', files: { 'scripts/a.sh': '# TODO' } },
			source: { expect: 'fail', files: { 'src/a.ts': '// TODO' } },
			clean: { expect: 'pass', files: { 'scripts/a.sh': 'echo', 'src/a.ts': 'ok' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).eval();
			expect(result!.evals.map(summarize)).toEqual([
				{
					eval: { id: 'clean', root: '.agents/tests/no-todo/evals/clean', expect: 'pass' },
					actual: 'pass',
					matches: true,
					findings: []
				},
				{
					eval: { id: 'docs', root: '.agents/tests/no-todo/evals/docs', expect: 'skip' },
					actual: 'skip',
					matches: true,
					findings: []
				},
				{
					eval: { id: 'script', root: '.agents/tests/no-todo/evals/script', expect: 'fail' },
					actual: 'fail',
					matches: true,
					findings: [{ path: 'scripts/a.sh', assertion: 'no-todo' }]
				},
				{
					eval: { id: 'source', root: '.agents/tests/no-todo/evals/source', expect: 'fail' },
					actual: 'fail',
					matches: true,
					findings: [{ path: 'src/a.ts', assertion: 'no-todo' }]
				}
			]);
		});
	});
});

describe('Agentests.eval with count', () => {
	/** A Test whose one assertion counts TODO markers over the whole file: at most one. */
	const fewTodos = validTest({
		id: 'few-todos',
		title: 'Few TODOs',
		assert: [
			{
				id: 'few-todos',
				description: 'A file holds at most one TODO marker.',
				error: 'Resolve the TODOs.',
				each: 'file',
				count: { mentions: { word: 'TODO', max: 1 } }
			}
		]
	});

	test('proves a Test of counts alone with no model call: decide is not stubbed and never reached', async () => {
		const files = testFolder(fewTodos, {
			one: { expect: 'pass', files: { 'src/a.ts': '// TODO once' } },
			two: { expect: 'fail', files: { 'src/a.ts': '// TODO\n// todo again' } },
			docs: { expect: 'skip', files: { 'docs/a.md': '// TODO TODO' } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig()).eval();
			expect(result!.evals.map(({ actual, matches }) => [actual, matches])).toEqual([
				['skip', true],
				['pass', true],
				['fail', true]
			]);
		});
	});
});

describe('Agentests.eval with an ignore marker', () => {
	/** A file failing `no-todo`, holding the marker of the Test `id`. */
	const markedFor = (id: string): string => `// TODO\n// ignore-agentests-${id}\n`;

	test('an eval whose only file holds the marker of the Test gets skip, with no model call, and the marker of another Test changes nothing', async () => {
		const files = testFolder(validTest(), {
			ignored: { expect: 'skip', files: { 'src/a.ts': markedFor('no-todo') } },
			other: { expect: 'fail', files: { 'src/a.ts': markedFor('no-fixme') } }
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).eval();
			expect(result!.evals.map(({ actual, matches }) => [actual, matches])).toEqual([
				['skip', true],
				['fail', true]
			]);
		});
		const ignored = testFolder(validTest(), {
			ignored: { expect: 'skip', files: { 'src/a.ts': markedFor('no-todo') } }
		});
		await inTempDir(ignored, async () => {
			const [result] = await new StubAgentests(validConfig()).eval();
			expect(result!.evals.map(({ actual }) => actual)).toEqual(['skip']);
		});
	});

	test('an eval with the marker in one of two files judges the other', async () => {
		const files = testFolder(validTest(), {
			mixed: {
				expect: 'fail',
				files: { 'src/a.ts': markedFor('no-todo'), 'src/b.ts': '// TODO' }
			}
		});
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), FAILING).eval();
			expect(summarize(result!.evals[0]!).findings).toEqual([
				{ path: 'src/b.ts', assertion: 'no-todo' }
			]);
		});
	});
});

describe('Agentests.eval with an ignore marker and folders', () => {
	/** A file failing `no-todo`, holding its marker. */
	const MARKED = '// TODO\n// ignore-agentests-no-todo\n';

	/** `no-todo` with no select, so its folders are inspected too. */
	const unselected = validTest({ select: undefined });

	/** `no-todo` with a glob that keeps the folders under `src/` too, though not `src` itself. */
	const folders = validTest({ select: { glob: 'src/**' } });

	test.each<[string, ReturnType<typeof validTest>, string, AgentTestOutcome, string[]]>([
		[
			'a marked file at the eval root, with no select, leaves nothing selected: skip',
			unselected,
			'a.ts',
			'skip',
			[]
		],
		[
			'a marked file in a folder, with no select, leaves the folder selected and judged: pass',
			unselected,
			'src/a.ts',
			'pass',
			['Directory "src" at "src":']
		],
		[
			'a marked file two folders down, with a glob keeping folders, leaves the folder it keeps selected and judged: pass',
			folders,
			'src/sub/a.ts',
			'pass',
			['Directory "sub" at "src/sub":']
		]
	])('%s', async (_, definition, path, actual, judged) => {
		const files = testFolder(definition, { only: { expect: 'skip', files: { [path]: MARKED } } });
		const grepped: string[] = [];
		const grep = async (input: string): Promise<number> => {
			grepped.push(input.split('\n')[0]!);
			return 0;
		};
		await inTempDir(files, async () => {
			const [result] = await new StubAgentests(validConfig(), { grep }).eval();
			expect(result!.evals.map((entry) => entry.actual)).toEqual([actual]);
			expect(result!.evals[0]!.findings).toEqual([]);
		});
		expect(grepped.sort()).toEqual(judged);
	});
});
