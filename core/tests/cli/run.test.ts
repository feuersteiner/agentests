import { describe, expect, test } from 'bun:test';
import { devNull } from 'node:os';
import { dirname } from 'node:path';
import type { AgentTestEnv } from '../../src/engines/types.ts';
import type { AgentTestCount } from '../../src/count/types.ts';
import type { AgentTestDefinition } from '../../src/loader/types.ts';
import { runCli } from '../helpers/cli.ts';
import { inDecisionServer } from '../helpers/decisions.ts';
import {
	configFile,
	ENV,
	testFolder,
	toYaml,
	validConfig,
	validTest
} from '../helpers/fixtures.ts';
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
	test.each<['line' | 'file', string[]]>([
		[
			'line',
			[
				'src/a.ts:1  no-todo/todo-free  Remove the TODO.  "// TODO: a"',
				'src/a.ts:3  no-todo/todo-free  Remove the TODO.  "// TODO: b"'
			]
		],
		['file', [todoLine('src/a.ts')]]
	])(
		'with each: %s, a source with two failing lines exits 1, printing each line with its number and quote by line, and one line for the file by file',
		async (each, printed) => {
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
					expect(findingLines(result.lines)).toEqual(printed);
				});
			});
		}
	);

	test('with each: line, every line that only warns prints with Warning: before the error, and the run exits 0', async () => {
		const judged = validTest({ assert: [{ ...noTodo.assert[0]!, each: 'line' }] });
		await inDecisionServer(0.5, async (url) => {
			const files = {
				...configFile({ decision: { ...validConfig().decision, url } }),
				...testFolder(judged),
				'src/a.ts': '// TODO: a\r\n\r\n// TODO: b\r\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(0);
				expect(findingLines(result.lines)).toEqual([
					'src/a.ts:1  no-todo/todo-free  Warning: Remove the TODO.  "// TODO: a"',
					'src/a.ts:3  no-todo/todo-free  Warning: Remove the TODO.  "// TODO: b"'
				]);
			});
		});
	});

	test('with each: line and a gate, the lines of a source the gate passes print as warnings, and those of a source it fails as failures', async () => {
		const gated = validTest({
			id: 'gated',
			gate: [{ fail: ['todo-free', 'fixme-free'] }],
			assert: [
				{ ...noTodo.assert[0]!, each: 'line' },
				{ ...noFixme.assert[0]!, each: 'line' }
			]
		});
		await inDecisionServer(0, async (url) => {
			const files = {
				...configFile({ decision: { ...validConfig().decision, url } }),
				...testFolder(gated),
				'src/a.ts': '// TODO\n',
				'src/b.ts': '// TODO\n// FIXME\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(findingLines(result.lines)).toEqual([
					'src/a.ts:1  gated/todo-free  Warning: Remove the TODO.  "// TODO"',
					'src/b.ts:1  gated/todo-free  Remove the TODO.  "// TODO"',
					'src/b.ts:2  gated/fixme-free  Remove the FIXME.  "// FIXME"'
				]);
			});
		});
	});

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

	test('exits 1 with a finding line, ending with what was counted and the bound, for a source breaking the count, without reaching the unreachable model', async () => {
		const sources = { 'docs/ok.md': 'one\ntwo\n', 'docs/long.md': 'one\ntwo\nthree\n' };
		await inTempRepo({ ...files, ...sources }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(1);
			expect(findingLines(result.lines)).toEqual([
				'docs/long.md  short-docs/two-lines  Split the doc.  3 lines, max 2'
			]);
			expect(result.stderr).toBe('');
		});
	});

	test('by line, exits 1 with a finding line for each line breaking the count, its number, what was counted, and its quote', async () => {
		const byLine = validTest({
			id: 'short-lines',
			title: 'Short lines',
			select: { glob: 'docs/**' },
			assert: [
				{
					id: 'five-chars',
					description: 'A line holds at most five characters.',
					error: 'Shorten the line.',
					each: 'line',
					count: { chars: { max: 5 } }
				}
			]
		});
		const sources = { 'docs/a.md': 'short\r\nmuch too long\r\n\r\nok\r\nlonger still\r\n' };
		await inTempRepo({ ...configFile(), ...testFolder(byLine), ...sources }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(1);
			expect(findingLines(result.lines)).toEqual([
				'docs/a.md:2  short-lines/five-chars  Shorten the line.  13 chars, max 5  "much too long"',
				'docs/a.md:5  short-lines/five-chars  Shorten the line.  12 chars, max 5  "longer still"'
			]);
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
			findings: [
				'docs/colon.md:1  counted/bounded  Fix it.  4 words, max 3  "Set key:value pairs"'
			],
			stderr: ''
		});
	});

	test('on Node, a pattern list whose patterns name a group alike validates and runs, each pattern counted alone', async () => {
		const count = { mentions: { pattern: ['(?<w>foo)', '(?<w>bar)'], max: 1 } };
		const result = await runCounting(count, { 'docs/a.md': 'foo bar\n', 'docs/b.md': 'bar\n' });
		expect(result).toEqual({
			exitCode: 1,
			findings: ['docs/a.md:1  counted/bounded  Fix it.  2 mentions, max 1  "foo bar"'],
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
			findings: [
				'docs/twice.md:1  counted/bounded  Fix it.  1 mention, max 0  "This is is a test."'
			],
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
			'docs/case.md:1  counted/bounded  Fix it.  1 mention, max 0  "Sum"',
			'docs/dotted.md:1  counted/bounded  Fix it.  1 mention, max 0  "I"'
		]);
	});
});

describe('agentests run with an ignore marker', () => {
	/** A source failing both Tests, holding the marker of `no-todo`. */
	const MARKED = '// TODO and FIXME\n// ignore-agentests-no-todo\n';

	/** The progress line a source holding the marker of `no-todo` prints. */
	const IGNORED = 'src/marked.ts has been ignored by ignore-agentests-no-todo';

	test('exits 0 with the ignored line under --verbose and no finding line when the only failing source holds the marker, without reaching the unreachable model', async () => {
		const files = { ...configFile(), ...testFolder(noTodo), 'src/marked.ts': MARKED };
		await inTempRepo(files, (dir) => {
			const result = runCli(['run', '--verbose'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(result.lines).toContain(IGNORED);
			expect(findingLines(result.lines)).toEqual([]);
			expect(result.stderr).toBe('');
		});
	});

	test('without --verbose, prints nothing at all for the ignored source, with the same exit code', async () => {
		const files = { ...configFile(), ...testFolder(noTodo), 'src/marked.ts': MARKED };
		await inTempRepo(files, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toBe('');
			expect(result.stderr).toBe('');
		});
	});

	test('exits 1 with the finding lines of the other Test and of the sources without the marker', async () => {
		await withFailingModel(async (setup) => {
			const files = { ...setup, 'src/marked.ts': MARKED, 'src/a.ts': '// TODO: a\n' };
			await inTempRepo(files, (dir) => {
				const result = runCli(['run', '--verbose'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(result.lines.filter((line) => line.includes('has been ignored'))).toEqual([IGNORED]);
				expect(findingLines(result.lines)).toEqual([
					fixmeLine('src/marked.ts'),
					todoLine('src/a.ts')
				]);
				const plain = runCli(['run'], { cwd: dir, env });
				expect(plain.exitCode).toBe(1);
				expect(plain.lines).toEqual([fixmeLine('src/marked.ts'), todoLine('src/a.ts')]);
			});
		});
	});
});

describe('agentests run quotes', () => {
	/** One character by its code point, so the file holds no escape a tool could rewrite. */
	const char = (code: number): string => String.fromCodePoint(code);

	/** The JSON escape of one UTF-16 code unit, as the printed quote writes it. */
	const escape = (code: number): string => `${'\\'}u${code.toString(16).padStart(4, '0')}`;

	const ESC = 0x1b;
	const NUL = 0x00;
	const DEL = 0x7f;
	const CSI = 0x9b;
	const RLO = 0x202e;
	const LS = 0x2028;
	const FAMILY = [0x1f469, 0x200d, 0x1f469, 0x200d, 0x1f467].map(char).join('');
	const ACUTE = char(0x301);

	/** Every line holding at least one character fails, so every line is quoted, with no model call. */
	const quoting = validTest({
		id: 'quotes',
		title: 'Quotes',
		select: { glob: 'docs/**' },
		assert: [
			{
				id: 'empty',
				description: 'No line holds a character.',
				error: 'Empty the line.',
				each: 'line',
				count: { chars: { max: 0 } }
			}
		]
	});

	/** The printed quotes of one file of lines, in order: what follows the detail on each finding line. */
	const quotesOf = async (lines: string[]): Promise<string[]> =>
		inTempRepo(
			{ ...configFile(), ...testFolder(quoting), 'docs/a.md': `${lines.join('\r\n')}\r\n` },
			(dir) => {
				const result = runCli(['run'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				const printed = findingLines(result.lines);
				expect(printed).toHaveLength(lines.length);
				return printed.map((line) => line.slice(line.indexOf(', max 0  ') + ', max 0  '.length));
			}
		);

	test('a quote is the line trimmed, as a JSON string, its quotes and backslashes escaped', async () => {
		const quotes = await quotesOf(['\t  say "hi" \\ there  ']);
		expect(quotes).toEqual(['"say \\"hi\\" \\\\ there"']);
		expect(quotes.map((quote) => JSON.parse(quote))).toEqual(['say "hi" \\ there']);
	});

	test('a control character, an ANSI escape, DEL, a C1 control, a bidirectional override and a line separator are escaped, so the line stays one line and moves no cursor', async () => {
		const line = `${char(ESC)}[31mred${char(ESC)}[0m ${char(NUL)}${char(DEL)}${char(CSI)}2J${char(RLO)}txt${char(LS)}end`;
		const [quote] = await quotesOf([line]);
		expect(quote).toBe(
			`"${escape(ESC)}[31mred${escape(ESC)}[0m ${escape(NUL)}${escape(DEL)}${escape(CSI)}2J${escape(RLO)}txt${escape(LS)}end"`
		);
		expect(JSON.parse(quote!)).toBe(line);
		expect(quote).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u);
	});

	test('a line of more than 120 characters is cut to 119 and an ellipsis; one of exactly 120 is printed whole', async () => {
		const quotes = await quotesOf(['a'.repeat(300), 'b'.repeat(120)]);
		expect(quotes).toEqual([`"${'a'.repeat(119)}…"`, `"${'b'.repeat(120)}"`]);
	});

	test('a joined emoji sequence or an accented letter as char 119 stays whole before the ellipsis, and a joined emoji as char 120 of 120 is printed whole', async () => {
		const quotes = await quotesOf([
			`${'a'.repeat(118)}${FAMILY}${'b'.repeat(5)}`,
			`${'a'.repeat(118)}e${ACUTE}${'b'.repeat(5)}`,
			`${'a'.repeat(119)}${FAMILY}`
		]);
		expect(quotes.map((quote) => JSON.parse(quote))).toEqual([
			`${'a'.repeat(118)}${FAMILY}…`,
			`${'a'.repeat(118)}e${ACUTE}…`,
			`${'a'.repeat(119)}${FAMILY}`
		]);
	});
});

describe('agentests run --report', () => {
	/** The usage the decisions stub reports with every answer. */
	const usage = { input_tokens: 120, output_tokens: 2 };

	/** `picky`: a `decide` of two criteria selects each source, then every TODO line is judged. */
	const picky = validTest({
		id: 'picky',
		title: 'Picky',
		select: { glob: 'src/**/*.ts', decide: ['Is it code?', 'Is it in scope?'] },
		assert: [{ ...noTodo.assert[0]!, each: 'line' }]
	});

	/** Two Tests over three sources: `picky` asks 2 criteria of each source, then judges the 2 TODO lines of the sources it keeps, and `no-fixme` judges 1 file. */
	const toFiles = (url: string): Record<string, string> => ({
		...configFile({ decision: { ...validConfig().decision, url } }),
		...testFolder(picky),
		...testFolder(noFixme),
		'src/a.ts': '// TODO: a\n// TODO: b\nconst a = 1;\n',
		'src/b.ts': 'export const b = 2;\n',
		'src/c.ts': '// FIXME\n'
	});

	test('prints one Report line after the run, summing the model calls of every Test, source, criterion, and line, whatever order they answer in', async () => {
		await inDecisionServer(
			1,
			(url) =>
				inTempRepo(toFiles(url), (dir) => {
					const result = runCli(['run', '--report'], { cwd: dir, env });
					expect(result.exitCode).toBe(0);
					expect(result.lines.at(-1)).toBe(
						'Report: 9 model call(s), 1080 input token(s), 18 output token(s).'
					);
					expect(result.lines.filter((line) => line.startsWith('Report:'))).toHaveLength(1);
				}),
			usage
		);
	});

	test('without --report, prints exactly what --report prints before its Report line, with the same exit code', async () => {
		await inDecisionServer(
			0,
			(url) =>
				inTempRepo(toFiles(url), (dir) => {
					const plain = runCli(['run'], { cwd: dir, env });
					const reported = runCli(['run', '--report'], { cwd: dir, env });
					expect(plain.exitCode).toBe(1);
					expect(reported.exitCode).toBe(plain.exitCode);
					expect(plain.stdout).not.toContain('Report:');
					expect(reported.stdout).toBe(
						`${plain.stdout}Report: 7 model call(s), 840 input token(s), 14 output token(s).\n`
					);
					expect(reported.stderr).toBe(plain.stderr);
				}),
			usage
		);
	});

	test('reports zero model calls and tokens when no source reaches the model', async () => {
		await inTempRepo({ ...setup, 'src/a.ts': 'export const a = 1;\n' }, (dir) => {
			const result = runCli(['run', '--report'], { cwd: dir, env });
			expect(result.exitCode).toBe(0);
			expect(result.lines.at(-1)).toBe(
				'Report: 0 model call(s), 0 input token(s), 0 output token(s).'
			);
		});
	});

	test('counts the calls and says the tokens are not reported when the provider sends no usage', async () => {
		await withFailingModel(async (files) => {
			await inTempRepo({ ...files, 'src/a.ts': '// TODO and FIXME\n' }, (dir) => {
				const result = runCli(['run', '--report'], { cwd: dir, env });
				expect(result.exitCode).toBe(1);
				expect(result.lines.at(-1)).toBe(
					'Report: 2 model call(s), input tokens not reported, output tokens not reported.'
				);
			});
		});
	});

	test('prints no Report line when the run stops with an error, and still exits 2', async () => {
		await inTempRepo(setup, (dir) => {
			const result = runCli(['run', 'missing', '--report'], { cwd: dir, env });
			expect(result.exitCode).toBe(2);
			expect(result.stdout).not.toContain('Report:');
			expect(result.stderr).toStartWith('Error: ');
		});
	});

	test('a finding whose error and quote read like a Report line keeps its two-space fields, and the Report line stays the last and only line without them', async () => {
		const mimic = 'Report: 1 model call(s), 1 input token(s), 1 output token(s).';
		const echo = validTest({
			id: 'echo',
			title: 'Echo',
			assert: [
				{
					id: 'echo',
					description: 'No report text.',
					error: mimic,
					grep: 'Report',
					each: 'line'
				}
			]
		});
		await inDecisionServer(
			0,
			(url) =>
				inTempRepo(
					{
						...configFile({ decision: { ...validConfig().decision, url } }),
						...testFolder(echo),
						'src/a.ts': `${mimic}\n`
					},
					(dir) => {
						const result = runCli(['run', '--report'], { cwd: dir, env });
						expect(result.exitCode).toBe(1);
						expect(findingLines(result.lines)).toEqual([
							`src/a.ts:1  echo/echo  ${mimic}  ${JSON.stringify(mimic)}`
						]);
						const reports = result.lines.filter(
							(line) => line.startsWith('Report: ') && !line.includes('  ')
						);
						expect(reports).toEqual([
							'Report: 1 model call(s), 7 input token(s), 1 output token(s).'
						]);
						expect(result.lines.at(-1)).toBe(reports[0]);
					}
				),
			{ input_tokens: 7, output_tokens: 1 }
		);
	});

	test('run --help names --report', async () => {
		await inTempDir({}, (dir) => {
			const result = runCli(['run', '--help'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toContain('--report');
			expect(result.stdout).toContain('Print the model calls and tokens used.');
		});
	});
});

describe('agentests run with a test.yaml for a newer agentests', () => {
	/** A third Test, `next`, written for format version 2. */
	const next = {
		'.agents/tests/next/test.yaml': toYaml({ ...validTest({ id: 'next' }), version: 2 })
	};

	test('exits 2 before any Test runs, naming the file and saying to upgrade agentests', async () => {
		await inTempRepo({ ...setup, ...next, 'src/a.ts': '// TODO\n' }, (dir) => {
			const result = runCli(['run'], { cwd: dir, env });
			expect(result.stderr).toBe(
				'Error: 1 of 3 test(s) invalid:\n.agents/tests/next/test.yaml\n' +
					'  version: 2 is newer than this package supports (1); upgrade agentests\n'
			);
			expect(findingLines(result.lines)).toEqual([]);
			expect(result.exitCode).toBe(2);
		});
	});

	test('run <id> of another Test runs it as usual', async () => {
		await withFailingModel(async (base) => {
			await inTempRepo({ ...base, ...next, 'src/a.ts': '// TODO\n' }, (dir) => {
				const result = runCli(['run', 'no-todo'], { cwd: dir, env });
				expect(findingLines(result.lines)).toEqual([todoLine('src/a.ts')]);
				expect(result.stderr).toBe('');
				expect(result.exitCode).toBe(1);
			});
		});
	});
});

describe('agentests run --verbose', () => {
	/** Each answer's usage, which makes the decisions stub answer concurrent requests out of request order. */
	const usage = { input_tokens: 120, output_tokens: 2 };

	/** `no-todo` judging line by line, so one source makes several model calls. */
	const byLine = validTest({
		assert: [
			{
				id: 'todo-free',
				description: 'No TODO.',
				error: 'Remove the TODO.',
				grep: 'TODO',
				each: 'line'
			}
		]
	});

	/** Both Tests over four sources: two fail `no-todo`, one of them `no-fixme` too, and one holds the marker of `no-todo`. */
	const toFiles = (url: string): Record<string, string> => ({
		...configFile({ decision: { ...validConfig().decision, url } }),
		...testFolder(byLine),
		...testFolder(noFixme),
		'src/a.ts': '// TODO: a\nconst a = 1;\n// TODO: b\n',
		'src/b.ts': '// TODO\n// FIXME\n',
		'src/c.ts': '// ignore-agentests-no-todo\n// TODO\n',
		'src/d.ts': 'export const d = 4;\n'
	});

	/** What the run prints by default: its finding lines, by Test, source, then line. */
	const FINDINGS = [
		'src/b.ts  no-fixme/fixme-free  Remove the FIXME.',
		'src/a.ts:1  no-todo/todo-free  Remove the TODO.  "// TODO: a"',
		'src/a.ts:3  no-todo/todo-free  Remove the TODO.  "// TODO: b"',
		'src/b.ts:1  no-todo/todo-free  Remove the TODO.  "// TODO"'
	];

	/** The progress lines the run printed before `--verbose`, before its finding lines; the two failures of `no-todo` print as their sources finish. */
	const PROGRESS = [
		'Scoping all sources',
		'6 source(s) in scope',
		'Test no-fixme',
		'Selecting among 6 source(s)',
		'src/a.ts has been selected',
		'src/b.ts has been selected',
		'src/c.ts has been selected',
		'src/d.ts has been selected',
		'4 of 6 source(s) selected',
		'Asserting 4 source(s) against 1 assertion(s)',
		'src/b.ts has failed fixme-free',
		'1 of 4 source(s) failed, 0 more only warned',
		'Test no-todo',
		'Selecting among 6 source(s)',
		'src/a.ts has been selected',
		'src/b.ts has been selected',
		'src/c.ts has been ignored by ignore-agentests-no-todo',
		'src/d.ts has been selected',
		'3 of 6 source(s) selected',
		'Asserting 3 source(s) against 1 assertion(s)',
		'src/a.ts has failed todo-free',
		'src/b.ts has failed todo-free',
		'2 of 3 source(s) failed, 0 more only warned'
	];

	/** One run of `args` with a decisions stub failing everything, answering in request order, or out of it given `answers`. */
	const runWith = (args: string[], answers?: typeof usage): Promise<ReturnType<typeof runCli>> =>
		inDecisionServer(
			0,
			(url) => inTempRepo(toFiles(url), (dir) => runCli(args, { cwd: dir, env })),
			answers
		);

	/** Each run's name and how the model answers it: in request order, or out of it; each one twice. */
	const ORDERS: [string, typeof usage | undefined][] = [
		['in request order', undefined],
		['out of request order', usage],
		['in request order, a second time', undefined],
		['out of request order, a second time', usage]
	];

	test.each(ORDERS)(
		'without it, prints exactly the finding lines, the same bytes on every run: %s',
		async (_, answers) => {
			const result = await runWith(['run'], answers);
			expect(result.stdout).toBe(`${FINDINGS.join('\n')}\n`);
			expect(result.stderr).toBe('');
			expect(result.exitCode).toBe(1);
		}
	);

	test.each(ORDERS.slice(0, 2))(
		'with it, prints the progress lines the run printed before the flag, then the same finding lines, with the same exit code: %s',
		async (_, answers) => {
			const result = await runWith(['run', '--verbose'], answers);
			expect(result.lines.slice(-FINDINGS.length)).toEqual(FINDINGS);
			expect(result.lines.slice(0, 10)).toEqual(PROGRESS.slice(0, 10));
			expect(result.lines.slice(0, -FINDINGS.length).sort()).toEqual([...PROGRESS].sort());
			expect(result.stderr).toBe('');
			expect(result.exitCode).toBe(1);
		}
	);

	test('with --report, the Report line still comes last', async () => {
		const result = await runWith(['run', '--verbose', '--report'], usage);
		expect(result.lines.slice(-FINDINGS.length - 1)).toEqual([
			...FINDINGS,
			'Report: 4 model call(s), 480 input token(s), 8 output token(s).'
		]);
		expect(result.lines).toHaveLength(PROGRESS.length + FINDINGS.length + 1);
	});

	test('an error prints the same on stderr and nothing on stdout, with or without it', async () => {
		await inTempRepo(setup, (dir) => {
			const plain = runCli(['run', 'missing'], { cwd: dir, env });
			const verbose = runCli(['run', 'missing', '--verbose'], { cwd: dir, env });
			expect(verbose.stderr).toBe(plain.stderr);
			expect(verbose.stderr).toStartWith('Error: ');
			expect(verbose.stdout).toBe('');
			expect(plain.stdout).toBe('');
			expect(verbose.exitCode).toBe(2);
		});
	});

	test('run --help names --verbose', async () => {
		await inTempDir({}, (dir) => {
			const result = runCli(['run', '--help'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toContain('--verbose  Also print progress lines as it works.');
		});
	});
});
