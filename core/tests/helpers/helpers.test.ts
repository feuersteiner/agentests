import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadDefinitions, loadEvalDefinitions } from '../../src/loader/index.ts';
import { StubAgentests } from './agentests.ts';
import { runCli } from './cli.ts';
import { stubEngines } from './engines.ts';
import { inDecisionServer } from './decisions.ts';
import { configFile, ENV, testFolder, toYaml, validConfig, validTest } from './fixtures.ts';
import { commitAll, git, initRepo, inTempRepo } from './git.ts';
import { inTempDir, makeTempDir, removeDir, writeFiles } from './temp.ts';

describe('temp', () => {
	test('writeFiles creates parent folders', () => {
		const dir = makeTempDir();
		try {
			writeFiles(dir, { 'a/b/c.txt': 'hi' });
			expect(readFileSync(join(dir, 'a/b/c.txt'), 'utf8')).toBe('hi');
		} finally {
			removeDir(dir);
		}
		expect(existsSync(dir)).toBe(false);
	});

	test('inTempDir runs in the directory and returns the result', async () => {
		const result = await inTempDir({ 'a.txt': 'a' }, (dir) => {
			expect(process.cwd()).toBe(dir);
			return readFileSync('a.txt', 'utf8');
		});
		expect(result).toBe('a');
	});

	test('inTempDir restores the working directory and removes the directory when the callback throws', async () => {
		const before = process.cwd();
		let seen = '';
		const run = inTempDir({}, (dir) => {
			seen = dir;
			throw new Error('boom');
		});
		await expect(run).rejects.toThrow('boom');
		expect(process.cwd()).toBe(before);
		expect(existsSync(seen)).toBe(false);
	});
});

describe('git', () => {
	test('inTempRepo commits the files with the local identity, without any global config', async () => {
		await inTempRepo({ 'a.txt': 'a' }, (dir) => {
			expect(git(dir, 'branch', '--show-current')).toBe('main');
			expect(git(dir, 'log', '--format=%an <%ae>')).toBe(
				'Agent Tests <agent-tests@example.invalid>'
			);
			expect(git(dir, 'config', '--show-origin', 'user.name')).toStartWith('file:.git/config');
			expect(git(dir, 'status', '--porcelain')).toBe('');
		});
	});

	test('initRepo and commitAll turn a plain directory into a repository', async () => {
		await inTempDir({ 'a.txt': 'a' }, (dir) => {
			initRepo(dir);
			commitAll(dir, 'first');
			expect(git(dir, 'log', '--format=%s')).toBe('first');
		});
	});
});

describe('fixtures', () => {
	test('configFile and testFolder load as validConfig, validTest, and the evals given', async () => {
		const evals = { clean: { expect: 'pass' as const, files: { 'src/a.ts': 'ok' } } };
		const files = { ...configFile(), ...testFolder(validTest(), evals, 'No TODO.') };
		expect(files['.agents/tests/no-todo/TEST.md']).toBe('No TODO.');
		expect(files['.agents/tests/no-todo/evals/clean/eval.yaml']).toBe(toYaml({ expect: 'pass' }));
		await inTempDir(files, () => {
			expect(loadConfig()).toEqual(validConfig());
			expect(loadDefinitions()).toEqual([validTest()]);
			expect(loadEvalDefinitions('no-todo')).toEqual([
				{ id: 'clean', root: '.agents/tests/no-todo/evals/clean', expect: 'pass' }
			]);
		});
	});
});

describe('stubEngines', () => {
	test('records calls in order and rejects for an engine without an implementation', async () => {
		const { engines, calls } = stubEngines({ grep: () => 2 });
		expect(await engines.grep('text', 'TODO')).toBe(2);
		await expect(engines.decide('text', 'Is it fine?')).rejects.toThrow('no implementation');
		expect(calls).toEqual([
			{ engine: 'grep', input: 'text', criteria: 'TODO' },
			{ engine: 'decide', input: 'text', criteria: 'Is it fine?' }
		]);
	});
});

describe('StubAgentests', () => {
	const files = { ...configFile(), 'src/a.ts': 'export const a = 1;\n' };
	/** A Test whose assertion has no grep, so every selected source reaches decide. */
	const modelTest = validTest({
		select: { glob: 'src/**/*.ts' },
		assert: [{ id: 'fine', description: 'Fine.', error: 'Not fine.' }]
	});

	/** StubAgentests with its engines exposed, to call reason, which no Test reaches. */
	class ExposedAgentests extends StubAgentests {
		public readonly reason = (): Promise<number> => this.engines.reason('text', 'Fine?');
	}

	test('rejects instead of reaching a decide or reason that is not stubbed', async () => {
		await inTempRepo({ ...files, ...testFolder(modelTest) }, async () => {
			await expect(new StubAgentests(validConfig()).run({ kind: 'all' })).rejects.toThrow(
				'decide is not stubbed'
			);
			const tests = new ExposedAgentests(validConfig(), { decide: async () => 0 });
			await expect(tests.reason()).rejects.toThrow('reason is not stubbed');
		});
	});

	test('uses the stubs given', async () => {
		await inTempRepo({ ...files, ...testFolder(modelTest) }, async () => {
			const passing = new StubAgentests(validConfig(), { decide: async () => 1 });
			expect((await passing.run({ kind: 'all' }))[0]?.findings).toEqual([]);
			const failing = new StubAgentests(validConfig(), { decide: async () => 0 });
			const [result] = await failing.run({ kind: 'all' });
			expect(result?.findings.map(({ source }) => source.path)).toEqual(['src/a.ts']);
			const exposed = new ExposedAgentests(validConfig(), { reason: async () => 0.5 });
			expect(await exposed.reason()).toBe(0.5);
		});
	});
});

describe('inDecisionServer', () => {
	test('answers every question with the probability, then stops', async () => {
		const decisions = await inDecisionServer(0.25, async (url) => {
			const response = await fetch(`${url}/decisions`, {
				method: 'POST',
				body: JSON.stringify({ questions: [{ name: 'a' }, { name: 'b' }] })
			});
			expect(await response.json()).toEqual({
				answers: [
					{ type: 'predicate', name: 'a', probability: 0.25 },
					{ type: 'predicate', name: 'b', probability: 0.25 }
				]
			});
			return `${url}/decisions`;
		});
		expect(decisions).toStartWith('http://localhost:');
		await expect(fetch(decisions, { method: 'POST', body: '{}' })).rejects.toThrow();
	});
});

describe('runCli', () => {
	test('returns the exit code, stdout, and its non-empty lines', async () => {
		await inTempDir({ ...configFile(), ...testFolder(validTest()) }, (dir) => {
			const result = runCli(['list'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toBe('no-todo  No TODO\n');
			expect(result.lines).toEqual(['no-todo  No TODO']);
		});
	});

	test('passes only the given environment to the child, never the parent one', async () => {
		const leaked = 'AGENT_TESTS_HELPER_LEAK';
		process.env[leaked] = 'leaked';
		try {
			await inDecisionServer(0, async (url) => {
				const decision = { ...validConfig().decision, url, apiKeyEnv: leaked };
				const files = {
					...configFile({ decision }),
					...testFolder(validTest()),
					'src/a.ts': '// TODO\n'
				};
				await inTempRepo(files, (dir) => {
					const hidden = runCli(['run'], { cwd: dir, env: { REASONING_KEY: ENV.REASONING_KEY! } });
					expect(hidden.exitCode).toBe(2);
					expect(hidden.stderr).toContain(`Missing environment variable: ${leaked}`);
					const given = runCli(['run'], {
						cwd: dir,
						env: { [leaked]: 'fake', REASONING_KEY: 'fake' }
					});
					expect(given.lines).toContain('src/a.ts  no-todo/no-todo  Remove the TODO.');
					expect(given.exitCode).toBe(1);
				});
			});
		} finally {
			delete process.env[leaked];
		}
	});

	test('runs in a temp directory holding a .env, whose variables the child loads', async () => {
		await inDecisionServer(0, async (url) => {
			const files = {
				...configFile({ decision: { ...validConfig().decision, url } }),
				...testFolder(validTest()),
				'src/a.ts': '// TODO\n',
				'.env': 'DECISION_KEY=fake\nREASONING_KEY=fake\n'
			};
			await inTempRepo(files, (dir) => {
				const result = runCli(['run'], { cwd: dir });
				expect(result.lines).toContain('src/a.ts  no-todo/no-todo  Remove the TODO.');
				expect(result.exitCode).toBe(1);
			});
		});
	});

	test('refuses a cwd inside the repository', () => {
		const root = fileURLToPath(new URL('../../..', import.meta.url));
		const core = fileURLToPath(new URL('../..', import.meta.url));
		expect(() => runCli(['list'], { cwd: root })).toThrow('inside the repository');
		expect(() => runCli(['list'], { cwd: core })).toThrow('inside the repository');
	});
});
