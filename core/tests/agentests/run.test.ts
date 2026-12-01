import { describe, expect, test } from 'bun:test';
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
	assert: [{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME' }]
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
			assert: [{ id: 'is-good', description: assert, error: 'Make it good.' }]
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
			{ id: 'no-fixme', description: 'No FIXME.', error: 'Fix it.', grep: 'FIXME' }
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
