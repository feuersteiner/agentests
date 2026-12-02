import { describe, expect, test } from 'bun:test';
import { devNull } from 'node:os';
import { dirname } from 'node:path';
import type { AgentTestEnv } from '../../src/engines/types.ts';
import type { AgentTestCount } from '../../src/count/types.ts';
import type { AgentTestDefinition } from '../../src/loader/types.ts';
import { runCli } from '../helpers/cli.ts';
import { inDecisionServer } from '../helpers/decisions.ts';
import { configFile, ENV, testFolder, validConfig, validTest } from '../helpers/fixtures.ts';
import { commitAll, git, inTempRepo } from '../helpers/git.ts';
import { inTempDir, writeFiles } from '../helpers/temp.ts';

/** The set variables of an environment map, as `runCli` takes them, plus Git without the developer's global or system config. */
const toCliEnv = (env: AgentTestEnv): Record<string, string> => ({
	...Object.fromEntries(
		Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)
	),
	GIT_CONFIG_GLOBAL: devNull,
	GIT_CONFIG_NOSYSTEM: '1'
});

/** The placeholder keys the config names. */
const env = toCliEnv(ENV);

/** The finding lines of a run: progress lines never hold two spaces in a row, finding lines always do. */
const findingLines = (lines: string[]): string[] => lines.filter((line) => line.includes('  '));

/** `no-todo`, whose assertion id differs from the Test id, so the line shows which is which. */
const noTodo = validTest({
	assert: [
		{
			id: 'todo-free',
			description: 'No TODO.',
			error: 'Remove the TODO.',
			grep: 'TODO',
			each: 'file'
		}
	]
});

/** `no-fixme`, a second Test. */
const noFixme: AgentTestDefinition = validTest({
	id: 'no-fixme',
	title: 'No FIXME',
	assert: [
		{
			id: 'fixme-free',
			description: 'No FIXME.',
			error: 'Remove the FIXME.',
			grep: 'FIXME',
			each: 'file'
		}
	]
});

/** The config and both Tests; the decision model at `url`, unreachable by default. */
const toSetup = (url = validConfig().decision.url): Record<string, string> => ({
	...configFile({ decision: { ...validConfig().decision, url } }),
	...testFolder(noTodo),
	...testFolder(noFixme)
});

/** The setup for the runs that stop before the decision model. */
const setup = toSetup();

/** Runs with the setup's decision model failing every source that reaches it. */
const withFailingModel = <T>(run: (setup: Record<string, string>) => T | Promise<T>): Promise<T> =>
	inDecisionServer(0, (url) => run(toSetup(url)));

/** The finding line `no-todo` reports for `path`. */
const todoLine = (path: string): string => `${path}  no-todo/todo-free  Remove the TODO.`;

/** The finding line `no-fixme` reports for `path`. */
const fixmeLine = (path: string): string => `${path}  no-fixme/fixme-free  Remove the FIXME.`;

describe('agentests run', () => {
	test('exits 0 with no finding line when no source fails', async () => {
		await inTempRepo({ ...setup, 'src/a.ts': 'export const a = 1;\n' }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(findingLines(result.lines)).toEqual([]);
		});
	});

	test('exits 1 with one `path  test/assertion  error` line per finding', async () => {
		await withFailingModel(async (setup) => {
			const files = {
				...setup,
				'src/a.ts': '// TODO: a\n',
				'src/b.ts': '// TODO and FIXME\n',
				'src/clean.ts': 'export const c = 3;\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines).sort()).toEqual(
					[todoLine('src/a.ts'), todoLine('src/b.ts'), fixmeLine('src/b.ts')].sort()
				);
			});
		});
	});

	test('exits 0 when every finding only warns, printing each with Warning: before the error', async () => {
		await inDecisionServer(0.5, async (url) => {
			const files = { ...toSetup(url), 'src/a.ts': '// TODO and FIXME\n', 'src/b.ts': 'ok\n' };
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(0);
				expect(findingLines(result.lines)).toEqual([
					'src/a.ts  no-fixme/fixme-free  Warning: Remove the FIXME.',
					'src/a.ts  no-todo/todo-free  Warning: Remove the TODO.'
				]);
			});
		});
	});

	test("exits 1 when a Test's own thresholds fail the score another Test only warns on", async () => {
		const strictFixme = validTest({ ...noFixme, thresholds: { warn: 0.25, fail: 0.5 } });
		await inDecisionServer(0.5, async (url) => {
			const files = {
				...toSetup(url),
				...testFolder(strictFixme),
				'src/a.ts': '// TODO and FIXME\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([
					fixmeLine('src/a.ts'),
					'src/a.ts  no-todo/todo-free  Warning: Remove the TODO.'
				]);
			});
		});
	});

	test('exits 0 with no finding line when the model clears every source', async () => {
		await inDecisionServer(1, async (url) => {
			await inTempRepo({ ...toSetup(url), 'src/a.ts': '// TODO and FIXME\n' }, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(0);
				expect(findingLines(result.lines)).toEqual([]);
			});
		});
	});

	test('run <id> runs only the Test with that id', async () => {
		await withFailingModel(async (setup) => {
			await inTempRepo({ ...setup, 'src/a.ts': '// TODO and FIXME\n' }, (dir) => {
				const result = runCli(['run', 'no-fixme'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([fixmeLine('src/a.ts')]);
			});
		});
	});

	test('an unknown id exits 2 with Error: on stderr', async () => {
		await inTempRepo({ ...setup, 'src/a.ts': '// TODO\n' }, (dir) => {
			const result = runCli(['run', 'no-such-test'], { cwd: dir, env });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toBe('Error: Unknown test: no-such-test\n');
			expect(findingLines(result.lines)).toEqual([]);
		});
	});

	test('--changed limits the files to uncommitted ones', async () => {
		await withFailingModel(async (setup) => {
			const files = { ...setup, 'src/committed.ts': '// TODO\n', 'src/edited.ts': 'ok\n' };
			await inTempRepo(files, (dir) => {
				writeFiles(dir, { 'src/edited.ts': '// TODO\n', 'src/new.ts': '// TODO\n' });
				const result = runCli(['run', '--changed'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([
					todoLine('src/edited.ts'),
					todoLine('src/new.ts')
				]);
			});
		});
	});

	test('--staged limits the files to staged ones', async () => {
		await withFailingModel(async (setup) => {
			const files = { ...setup, 'src/committed.ts': '// TODO\n', 'src/unstaged.ts': 'ok\n' };
			await inTempRepo(files, (dir) => {
				writeFiles(dir, { 'src/staged.ts': '// TODO\n', 'src/unstaged.ts': '// TODO\n' });
				git(dir, 'add', 'src/staged.ts');
				const result = runCli(['run', '--staged'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([todoLine('src/staged.ts')]);
			});
		});
	});

	test('--base <ref> limits the files to those changed since the ref', async () => {
		await withFailingModel(async (setup) => {
			await inTempRepo({ ...setup, 'src/old.ts': '// TODO\n' }, (dir) => {
				git(dir, 'switch', '--quiet', '--create', 'feature');
				writeFiles(dir, { 'src/feature.ts': '// TODO\n' });
				commitAll(dir, 'feature work');
				writeFiles(dir, { 'src/uncommitted.ts': '// TODO\n' });
				const result = runCli(['run', '--base', 'main'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([todoLine('src/feature.ts')]);
			});
		});
	});

	const scopePairs: [string, string[]][] = [
		['--changed and --staged', ['--changed', '--staged']],
		['--changed and --base', ['--changed', '--base', 'main']],
		['--staged and --base', ['--staged', '--base', 'main']]
	];

	test.each(scopePairs)('two scope flags together exit 2: %s', async (_name, flags) => {
		await inTempRepo({ ...setup, 'src/a.ts': '// TODO\n' }, (dir) => {
			const result = runCli(['run', ...flags], { cwd: dir, env });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toBe('Error: Use only one of --changed, --staged, and --base\n');
		});
	});

	test('a missing config exits 2 with the init hint', async () => {
		const files = { ...testFolder(noTodo), 'src/a.ts': '// TODO\n' };
		await inTempRepo(files, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toBe('Error: Missing agentests.config.yaml; run `agentests init`\n');
		});
	});

	test('a missing DECISION_KEY exits 2 naming it, even for glob and grep only Tests', async () => {
		await inTempRepo({ ...setup, 'src/a.ts': '// TODO\n' }, (dir) => {
			const result = runCli(['run'], {
				cwd: dir,
				env: toCliEnv({ ...ENV, DECISION_KEY: undefined })
			});
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toBe('Error: Missing environment variable: DECISION_KEY\n');
		});
	});

	test('outside a Git repository exits 2', async () => {
		await inTempDir({ ...setup, 'src/a.ts': '// TODO\n' }, (dir) => {
			const outside = { ...env, GIT_CEILING_DIRECTORIES: dirname(dir) };
			const result = runCli(['run'], { cwd: dir, env: outside });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toStartWith('Error: ');
			expect(result.stderr).toContain('not a git repository');
			expect(findingLines(result.lines)).toEqual([]);
		});
	});

	test('findings go to stdout and errors to stderr', async () => {
		await withFailingModel(async (setup) => {
			await inTempRepo({ ...setup, 'src/a.ts': '// TODO\n' }, (dir) => {
				const found = runCli(['run', 'no-todo'], { cwd: dir, env });
				expect(found.stdout).toContain(`${todoLine('src/a.ts')}\n`);
				expect(found.stderr).toBe('');
				const failed = runCli(['run', 'no-such-test'], { cwd: dir, env });
				expect(failed.stderr).toStartWith('Error: ');
				expect(failed.stdout).not.toContain('Error:');
			});
		});
	});
});

describe('agentests run with a gate', () => {
	/** `gated`, failing a source only when it holds both a TODO and a FIXME. */
	const gated = validTest({
		id: 'gated',
		gate: [{ fail: ['todo-free', 'fixme-free'] }],
		assert: [...noTodo.assert, ...noFixme.assert]
	});

	/** Runs `run` with only `gated` and the decision model failing every source that reaches it. */
	const runGated = (sources: Record<string, string>) =>
		inDecisionServer(0, (url) =>
			inTempRepo(
				{
					...configFile({ decision: { ...validConfig().decision, url } }),
					...testFolder(gated),
					...sources
				},
				(dir) => runCli(['run'], { cwd: dir, env })
			)
		);

	test('exits 0 when no source meets the gate, printing its failures as warnings', async () => {
		const result = await runGated({ 'src/a.ts': '// TODO\n', 'src/b.ts': '// FIXME\n' });
		expect(result.exitCode).toBe(0);
		expect(findingLines(result.lines)).toEqual([
			'src/a.ts  gated/todo-free  Warning: Remove the TODO.',
			'src/b.ts  gated/fixme-free  Warning: Remove the FIXME.'
		]);
	});

	test('exits 1 when a source meets the gate, printing its findings as failures', async () => {
		const result = await runGated({ 'src/a.ts': '// TODO\n', 'src/b.ts': '// TODO and FIXME\n' });
		expect(result.exitCode).toBe(1);
		expect(findingLines(result.lines)).toEqual([
			'src/a.ts  gated/todo-free  Warning: Remove the TODO.',
			'src/b.ts  gated/todo-free  Remove the TODO.',
			'src/b.ts  gated/fixme-free  Remove the FIXME.'
		]);
	});
});

describe('agentests run with each', () => {
	test.each<['line' | 'file']>([['line'], ['file']])(
		'with each: %s, a source with two failing lines prints one finding line and exits 1',
		async (each) => {
			const judged = validTest({ assert: [{ ...noTodo.assert[0]!, each }] });
			await inDecisionServer(0, async (url) => {
				const files = {
					...configFile({ decision: { ...validConfig().decision, url } }),
					...testFolder(judged),
					'src/a.ts': '// TODO: a\nconst a = 1;\n// TODO: b\n'
				};
				await inTempRepo(files, (dir) => {
					const result = runCli(['run'], { cwd: dir, env });
					expect(result.exitCode).toBe(1);
					expect(findingLines(result.lines)).toEqual([todoLine('src/a.ts')]);
				});
			});
		}
	);

	test('with each: line, a source whose grep matches no line exits 0 without a model call', async () => {
		const judged = validTest({ assert: [{ ...noTodo.assert[0]!, each: 'line' }] });
		const files = { ...configFile(), ...testFolder(judged), 'src/a.ts': 'const a = 1;\n\n' };
		await inTempRepo(files, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(findingLines(result.lines)).toEqual([]);
		});
	});
});

describe('agentests run with assumes', () => {
	test('a Test with assumes prints the same finding lines and exit code, and never its assumes', async () => {
		const testAssumes = 'The team ships from main.';
		const assertionAssumes = 'Work is tracked in the issue tracker.';
		const assumed = validTest({
			assumes: testAssumes,
			assert: [{ ...noTodo.assert[0]!, assumes: assertionAssumes }]
		});
		await inDecisionServer(0, async (url) => {
			const files = {
				...configFile({ decision: { ...validConfig().decision, url } }),
				...testFolder(assumed),
				'src/a.ts': '// TODO: a\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([todoLine('src/a.ts')]);
				expect(result.stdout).not.toContain(testAssumes);
				expect(result.stdout).not.toContain(assertionAssumes);
			});
		});
	});
});

describe('agentests run with several selectors', () => {
	test('prints one finding line per source either selector selects, a source both select once, and never a selector id', async () => {
		const selected = validTest({
			select: [
				{ id: 'sources', glob: 'src/**/*.ts' },
				{ id: 'everything-typescript', glob: '**/*.ts' }
			],
			assert: noTodo.assert
		});
		await inDecisionServer(0, async (url) => {
			const files = {
				...configFile({ decision: { ...validConfig().decision, url } }),
				...testFolder(selected),
				'lib/b.ts': '// TODO: b\n',
				'src/a.ts': '// TODO: a\n',
				'docs/c.md': '// TODO: c\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([todoLine('lib/b.ts'), todoLine('src/a.ts')]);
				expect(result.stdout).not.toContain('everything-typescript');
			});
		});
	});
});

describe('agentests run with count', () => {
	/** A Test judged by a count alone: at most two lines per file under `docs/`. */
	const short = validTest({
		id: 'short-docs',
		title: 'Short docs',
		select: { glob: 'docs/**' },
		assert: [
			{
				id: 'two-lines',
				description: 'A doc holds at most two lines.',
				error: 'Split the doc.',
				each: 'file',
				count: { lines: { max: 2 } }
			}
		]
	});

	/** The config, its decision model unreachable, and the Test. */
	const files = { ...configFile(), ...testFolder(short) };

	test('exits 1 with a finding line for a source breaking the count, without reaching the unreachable model', async () => {
		const sources = { 'docs/ok.md': 'one\ntwo\n', 'docs/long.md': 'one\ntwo\nthree\n' };
		await inTempRepo({ ...files, ...sources }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(1);
			expect(findingLines(result.lines)).toEqual([
				'docs/long.md  short-docs/two-lines  Split the doc.'
			]);
			expect(result.stderr).toBe('');
		});
	});

	test('exits 0 with no finding line when every source keeps the count', async () => {
		await inTempRepo({ ...files, 'docs/ok.md': 'one\ntwo\n' }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(findingLines(result.lines)).toEqual([]);
		});
	});

	/** Runs `run` on Node over a Test counting by `count` and the given docs; returns the exit code, finding lines, and stderr. */
	const runCounting = async (
		count: AgentTestCount,
		docs: Record<string, string>,
		extra: Record<string, string> = {}
	) => {
		const test = validTest({
			id: 'counted',
			title: 'Counted',
			select: { glob: 'docs/**' },
			assert: [{ id: 'bounded', description: 'Bounded.', error: 'Fix it.', each: 'line', count }]
		});
		return inTempRepo({ ...configFile(), ...testFolder(test), ...docs }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env: { ...env, ...extra } });
			return {
				exitCode: result.exitCode,
				findings: findingLines(result.lines),
				stderr: result.stderr
			};
		});
	};

	test('on Node, a colon between letters ends a word, as under Bun: `Set key:value pairs` is four words', async () => {
		const result = await runCounting(
			{ words: { max: 3 } },
			{ 'docs/colon.md': 'Set key:value pairs\n', 'docs/plain.md': 'Set keyvalue pairs\n' }
		);
		expect(result).toEqual({
			exitCode: 1,
			findings: ['docs/colon.md  counted/bounded  Fix it.'],
			stderr: ''
		});
	});

	test('on Node, a pattern list whose patterns name a group alike validates and runs, each pattern counted alone', async () => {
		const count = { mentions: { pattern: ['(?<w>foo)', '(?<w>bar)'], max: 1 } };
		const result = await runCounting(count, { 'docs/a.md': 'foo bar\n', 'docs/b.md': 'bar\n' });
		expect(result).toEqual({
			exitCode: 1,
			findings: ['docs/a.md  counted/bounded  Fix it.'],
			stderr: ''
		});
	});

	test('on Node, a backreference in a pattern list points at its own group', async () => {
		const count = { mentions: { pattern: ['(TODO|FIXME)', '\\b(\\w+)\\s+\\1\\b'], max: 0 } };
		const result = await runCounting(count, {
			'docs/fox.md': 'The quick brown fox jumps over the lazy dog.\n',
			'docs/twice.md': 'This is is a test.\n'
		});
		expect(result).toEqual({
			exitCode: 1,
			findings: ['docs/twice.md  counted/bounded  Fix it.'],
			stderr: ''
		});
	});

	test('on Node, in a Turkish locale, a word matches whole next to accented letters and in any case', async () => {
		const count = { mentions: { word: ['sum', 'i'], max: 0 } };
		const result = await runCounting(
			count,
			{ 'docs/accents.md': 'résumé İı\n', 'docs/case.md': 'Sum\n', 'docs/dotted.md': 'I\n' },
			{ LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' }
		);
		expect(result.exitCode).toBe(1);
		expect(result.findings.sort()).toEqual([
			'docs/case.md  counted/bounded  Fix it.',
			'docs/dotted.md  counted/bounded  Fix it.'
		]);
	});
});

describe('agentests run with an ignore marker', () => {
	/** A source failing both Tests, holding the marker of `no-todo`. */
	const MARKED = '// TODO and FIXME\n// ignore-agentests-no-todo\n';

	/** The progress line a source holding the marker of `no-todo` prints. */
	const IGNORED = 'src/marked.ts has been ignored by ignore-agentests-no-todo';

	test('exits 0 with the ignored line and no finding line when the only failing source holds the marker, without reaching the unreachable model', async () => {
		const files = { ...configFile(), ...testFolder(noTodo), 'src/marked.ts': MARKED };
		await inTempRepo(files, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(result.lines).toContain(IGNORED);
			expect(findingLines(result.lines)).toEqual([]);
			expect(result.stderr).toBe('');
		});
	});

	test('exits 1 with the finding lines of the other Test and of the sources without the marker', async () => {
		await withFailingModel(async (setup) => {
			const files = { ...setup, 'src/marked.ts': MARKED, 'src/a.ts': '// TODO: a\n' };
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(result.lines.filter((line) => line.includes('has been ignored'))).toEqual([IGNORED]);
				expect(findingLines(result.lines)).toEqual([
					fixmeLine('src/marked.ts'),
					todoLine('src/a.ts')
				]);
			});
		});
	});
});
