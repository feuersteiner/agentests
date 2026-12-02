import { describe, expect, test } from 'bun:test';
import { AssertOrchestrator } from '../../src/assert/index.ts';
import { createGlobEngine } from '../../src/engines/glob.ts';
import { createGrepEngine } from '../../src/engines/grep.ts';
import { EvalOrchestrator } from '../../src/eval/index.ts';
import { GateOrchestrator } from '../../src/gate/index.ts';
import { ScopeOrchestrator } from '../../src/scope/index.ts';
import { SelectOrchestrator } from '../../src/select/index.ts';
import { stubEngines } from '../helpers/engines.ts';
import { testFolder, validConfig, validTest } from '../helpers/fixtures.ts';
import { inTempDir } from '../helpers/temp.ts';
import type { EngineCall } from '../helpers/engines.ts';
import type { AgentTestFindingOutcome } from '../../src/assert/types.ts';
import type { AgentTestEvalResult, AgentTestOutcome } from '../../src/eval/types.ts';
import type { AgentTestDefinition } from '../../src/loader/types.ts';

/** The eval folder, as the loader gives its root: relative to the repository root. */
const ROOT = '.agents/tests/no-todo/evals/clean';

interface EvalRun {
	result: AgentTestEvalResult;
	calls: EngineCall[];
}

/** Runs the Test on an eval folder holding `files`, with real scope, select, and assert orchestrators and stub engines: glob and grep real, decide giving `score`, for every input or by input, by default 0, failing every source it judges. */
const runEval = async (
	files: Record<string, string>,
	{
		test = validTest(),
		expected = 'pass',
		ignore = validConfig().ignore,
		score = 0
	}: {
		test?: AgentTestDefinition;
		expected?: AgentTestOutcome;
		ignore?: string[];
		score?: number | ((input: string) => number);
	} = {}
): Promise<EvalRun> => {
	const glob = createGlobEngine();
	const grep = createGrepEngine();
	const { engines, calls } = stubEngines({
		glob,
		grep,
		decide: (input) => (typeof score === 'number' ? score : score(input))
	});
	const orchestrator = new EvalOrchestrator(
		new ScopeOrchestrator(ignore),
		new SelectOrchestrator(engines),
		new AssertOrchestrator(engines),
		new GateOrchestrator()
	);
	return inTempDir(testFolder(test, { clean: { expect: expected, files } }), async () => {
		const result = await orchestrator.run(test, { id: 'clean', root: ROOT, expect: expected });
		return { result, calls };
	});
};

/** The inputs one engine received, sorted. */
const inputsOf = (calls: EngineCall[], engine: EngineCall['engine']): string[] =>
	calls
		.filter((call) => call.engine === engine)
		.map((call) => call.input)
		.sort();

/** Each finding as its source path and assertion id. */
const toPairs = (result: AgentTestEvalResult): string[][] =>
	result.findings.map(({ source, assertion }) => [source.path, assertion.id]);

describe('EvalOrchestrator', () => {
	test('actual is skip when nothing is selected, and the assert engines are never called', async () => {
		const { result, calls } = await runEval({ 'README.md': 'TODO\n', 'lib/a.js': 'TODO\n' });
		expect(result.actual).toBe('skip');
		expect(result.findings).toEqual([]);
		expect(calls.filter((call) => call.engine !== 'glob')).toEqual([]);
	});

	test('actual is fail when there is a finding', async () => {
		const { result } = await runEval({ 'src/a.ts': '// TODO\n', 'src/b.ts': 'ok\n' });
		expect(result.actual).toBe('fail');
	});

	test('actual is pass when the only findings are warnings, which the result keeps', async () => {
		const { result } = await runEval({ 'src/a.ts': '// TODO\n' }, { score: 0.5 });
		expect(result.actual).toBe('pass');
		expect(result.matches).toBe(true);
		expect(result.findings.map(({ source, outcome }) => [source.path, outcome])).toEqual([
			['src/a.ts', 'warn']
		]);
	});

	test('actual is fail when a failing finding sits beside a warning', async () => {
		const twoAssertions = validTest({
			assert: [
				...validTest().assert,
				{
					id: 'no-fixme',
					description: 'No FIXME.',
					error: 'Remove the FIXME.',
					grep: 'FIXME',
					each: 'file'
				}
			]
		});
		const files = { 'src/a.ts': '// TODO\n', 'src/b.ts': '// FIXME\n' };
		const score = (input: string): number => (input.includes('TODO') ? 0.5 : 0);
		const { result } = await runEval(files, { test: twoAssertions, expected: 'fail', score });
		expect(result.actual).toBe('fail');
		expect(result.findings.map(({ source, outcome }) => [source.path, outcome])).toEqual([
			['src/a.ts', 'warn'],
			['src/b.ts', 'fail']
		]);
	});

	test.each<[string, { warn: number; fail: number }, AgentTestOutcome]>([
		['fail', { warn: 0.25, fail: 0.5 }, 'fail'],
		['pass with a warning', { warn: 0.25, fail: 0.75 }, 'pass'],
		['pass with no finding', { warn: 0.6, fail: 0.75 }, 'pass']
	])(
		"the Test's thresholds decide the outcome of a decide score of 0.5: %s",
		async (_, thresholds, actual) => {
			const test = validTest({ thresholds });
			const { result } = await runEval({ 'src/a.ts': '// TODO\n' }, { test, score: 0.5 });
			expect(result.actual).toBe(actual);
		}
	);

	test('actual is pass when something is selected and there is no finding', async () => {
		const { result, calls } = await runEval({ 'src/a.ts': 'ok\n' });
		expect(inputsOf(calls, 'grep')).toEqual(['ok\n']);
		expect(result.actual).toBe('pass');
	});

	test.each([
		['pass', { 'src/a.ts': 'ok\n' }, true],
		['fail', { 'src/a.ts': 'ok\n' }, false],
		['skip', { 'src/a.ts': 'ok\n' }, false],
		['fail', { 'src/a.ts': '// TODO\n' }, true],
		['pass', { 'src/a.ts': '// TODO\n' }, false],
		['skip', { 'README.md': 'ok\n' }, true],
		['pass', { 'README.md': 'ok\n' }, false]
	] as [AgentTestOutcome, Record<string, string>, boolean][])(
		'matches only when actual equals expect %s (case %#)',
		async (expected, files, matches) => {
			const { result } = await runEval(files, { expected });
			expect(result.matches).toBe(matches);
			expect(result.eval.expect).toBe(expected);
		}
	);

	test('the eval.yaml at the eval root is not a source, while a nested eval.yaml is', async () => {
		const yamlTest = validTest({
			select: { glob: '**/eval.yaml' },
			assert: [
				{
					id: 'no-expect',
					description: 'No expect.',
					error: 'Expect.',
					grep: 'expect',
					each: 'file'
				}
			]
		});
		const { result, calls } = await runEval(
			{ 'nested/eval.yaml': 'expect: pass\n' },
			{ test: yamlTest }
		);
		expect(inputsOf(calls, 'glob')).toEqual(['nested', 'nested/eval.yaml']);
		expect(toPairs(result)).toEqual([['nested/eval.yaml', 'no-expect']]);
	});

	test('the paths the Test globs see are relative to the eval folder', async () => {
		const { result, calls } = await runEval({ 'src/a.ts': 'ok\n', 'src/lib/b.ts': 'ok\n' });
		expect(inputsOf(calls, 'glob')).toEqual(['src', 'src/a.ts', 'src/lib', 'src/lib/b.ts']);
		expect(result.actual).toBe('pass');
	});

	test('returns the eval and the findings, by source then assertion', async () => {
		const twoAssertions = validTest({
			assert: [
				...validTest().assert,
				{
					id: 'no-fixme',
					description: 'No FIXME.',
					error: 'Remove the FIXME.',
					grep: 'FIXME',
					each: 'file'
				}
			]
		});
		const files = { 'src/a.ts': '// TODO FIXME\n', 'src/b.ts': 'ok\n', 'src/c.ts': '// TODO\n' };
		const { result } = await runEval(files, { test: twoAssertions, expected: 'fail' });
		expect(result.eval).toEqual({ id: 'clean', root: ROOT, expect: 'fail' });
		expect(toPairs(result)).toEqual([
			['src/a.ts', 'no-todo'],
			['src/a.ts', 'no-fixme'],
			['src/c.ts', 'no-todo']
		]);
	});

	test.each([
		['a custom glob', ['src/generated/**'], 'src/generated/a.ts'],
		['the default ignore', validConfig().ignore, 'src/node_modules/a.ts']
	])('the config ignore globs apply inside the eval folder: %s', async (_, ignore, ignored) => {
		const files = { 'src/a.ts': 'ok\n', [ignored]: '// TODO\n' };
		const { result, calls } = await runEval(files, { ignore });
		expect(inputsOf(calls, 'glob')).not.toContain(ignored);
		expect(result.findings).toEqual([]);
		expect(result.actual).toBe('pass');
	});
});

describe('EvalOrchestrator with a gate', () => {
	/** `no-todo` with a FIXME assertion too, whose gate fails a source only when both reach `level`. */
	const gated = (level: 'fail' | 'warn'): AgentTestDefinition =>
		validTest({
			gate: [{ [level]: ['no-todo', 'no-fixme'] }],
			assert: [
				...validTest().assert,
				{
					id: 'no-fixme',
					description: 'No FIXME.',
					error: 'Remove the FIXME.',
					grep: 'FIXME',
					each: 'file'
				}
			]
		});

	test.each<
		[
			string,
			'fail' | 'warn',
			number,
			Record<string, string>,
			AgentTestOutcome,
			AgentTestFindingOutcome[]
		]
	>([
		[
			'a failure that does not meet the gate gives pass',
			'fail',
			0,
			{ 'src/a.ts': '// TODO\n' },
			'pass',
			['warn']
		],
		[
			'a source meeting the gate gives fail',
			'fail',
			0,
			{ 'src/a.ts': '// TODO FIXME\n' },
			'fail',
			['fail', 'fail']
		],
		[
			'warnings meeting a gate of warnings give fail',
			'warn',
			0.5,
			{ 'src/a.ts': '// TODO FIXME\n' },
			'fail',
			['fail', 'fail']
		],
		[
			'nothing selected gives skip, gate or not',
			'fail',
			0,
			{ 'README.md': 'TODO FIXME\n' },
			'skip',
			[]
		]
	])('%s', async (_, level, score, files, actual, outcomes) => {
		const { result } = await runEval(files, { test: gated(level), expected: actual, score });
		expect(result.actual).toBe(actual);
		expect(result.matches).toBe(true);
		expect(result.findings.map(({ outcome }) => outcome)).toEqual(outcomes);
	});
});

describe('EvalOrchestrator with several selectors', () => {
	/** `no-todo` selecting the TypeScript files under `src/` or under `lib/`, the two overlapping on `lib/shared/`. */
	const twoSelectors = validTest({
		select: [
			{ id: 'sources', glob: ['src/**/*.ts', 'lib/shared/**/*.ts'] },
			{ id: 'library', glob: 'lib/**/*.ts' }
		]
	});

	test('actual is skip when no selector selects anything, and the assert engines are never called', async () => {
		const { result, calls } = await runEval(
			{ 'README.md': 'TODO\n', 'docs/a.ts': 'TODO\n' },
			{ test: twoSelectors, expected: 'skip' }
		);
		expect(result.actual).toBe('skip');
		expect(result.matches).toBe(true);
		expect(calls.filter((call) => call.engine !== 'glob')).toEqual([]);
	});

	test('a source either selector selects is asserted, once even when both select it', async () => {
		const { result, calls } = await runEval(
			{ 'lib/a.ts': '// TODO\n', 'lib/shared/b.ts': '// TODO\n', 'src/c.ts': '// TODO\n' },
			{ test: twoSelectors, expected: 'fail' }
		);
		expect(result.actual).toBe('fail');
		expect(toPairs(result)).toEqual([
			['lib/a.ts', 'no-todo'],
			['lib/shared/b.ts', 'no-todo'],
			['src/c.ts', 'no-todo']
		]);
		expect(inputsOf(calls, 'decide')).toEqual(['// TODO\n', '// TODO\n', '// TODO\n']);
	});
});
