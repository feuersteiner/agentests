import { describe, expect, test } from 'bun:test';
import { runCli } from '../helpers/cli.ts';
import { inDecisionServer } from '../helpers/decisions.ts';
import {
	ENV,
	configFile,
	testFolder,
	toYaml,
	validConfig,
	validTest
} from '../helpers/fixtures.ts';
import { git } from '../helpers/git.ts';
import { inTempDir } from '../helpers/temp.ts';

/** The placeholder keys, typed as the child environment `runCli` takes. */
const KEYS = ENV as Record<string, string>;

/** A Test that fails each TypeScript file under `src/` holding FIXME. */
const noFixme = validTest({
	id: 'no-fixme',
	title: 'No FIXME',
	assert: [
		{
			id: 'no-fixme',
			description: 'No FIXME.',
			error: 'Remove the FIXME.',
			grep: 'FIXME',
			each: 'file'
		}
	]
});

/** Evals of `no-todo` that all match: one clean, one with a TODO, one with nothing selected. */
const MATCHING = {
	clean: { expect: 'pass' as const, files: { 'src/a.ts': 'export const a = 1;\n' } },
	dirty: { expect: 'fail' as const, files: { 'src/a.ts': '// TODO: finish\n' } },
	empty: { expect: 'skip' as const, files: { 'README.md': 'TODO\n' } }
};

/** The config with the decision model at `url`. */
const configAt = (url: string): Record<string, string> =>
	configFile({ decision: { ...validConfig().decision, url } });

describe('agentests eval', () => {
	test('exits 0 and ends with the count line when every eval matches', async () => {
		await inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(validTest(), MATCHING) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.at(-1)).toBe('3 of 3 eval(s) match.');
			})
		);
	});

	test('exits 1 and prints each mismatching eval, then the count line', async () => {
		const evals = {
			clean: MATCHING.clean,
			dirty: { expect: 'pass' as const, files: { 'src/a.ts': '// TODO\n' } },
			empty: { expect: 'fail' as const, files: { 'README.md': 'TODO\n' } }
		};
		await inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(validTest(), evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(1);
				expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
					'no-todo/dirty  expected pass, got fail',
					'no-todo/empty  expected fail, got skip'
				]);
				expect(result.lines.at(-1)).toBe('1 of 3 eval(s) match.');
			})
		);
	});

	test('exits 0 when the evals match with warnings, printing the warning count of each', async () => {
		const evals = {
			clean: MATCHING.clean,
			borderline: { expect: 'pass' as const, files: { 'src/a.ts': '// TODO\n' } }
		};
		await inDecisionServer(0.5, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(validTest(), evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
					'no-todo/borderline  expected pass, got pass, 1 warning(s)'
				]);
				expect(result.lines).not.toContain('✓ Expected pass, got pass, 1 warning(s)');
				expect(result.lines.at(-1)).toBe('2 of 2 eval(s) match.');
				const verbose = runCli(['eval', '--verbose'], { cwd: dir, env: KEYS });
				expect(verbose.lines).toContain('✓ Expected pass, got pass, 1 warning(s)');
				expect(verbose.lines.at(-1)).toBe('2 of 2 eval(s) match.');
			})
		);
	});

	test('exits 1 when an eval expecting fail gets only a warning', async () => {
		const evals = { borderline: { expect: 'fail' as const, files: { 'src/a.ts': '// TODO\n' } } };
		await inDecisionServer(0.5, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(validTest(), evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(1);
				expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
					'no-todo/borderline  expected fail, got pass, 1 warning(s)'
				]);
				expect(result.lines.at(-1)).toBe('0 of 1 eval(s) match.');
			})
		);
	});

	test("the Test's own thresholds turn the same score into a failure", async () => {
		const strict = validTest({ thresholds: { warn: 0.25, fail: 0.5 } });
		const evals = { borderline: { expect: 'fail' as const, files: { 'src/a.ts': '// TODO\n' } } };
		await inDecisionServer(0.5, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(strict, evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([]);
				expect(result.lines.at(-1)).toBe('1 of 1 eval(s) match.');
			})
		);
	});

	test('runs only the Test named by the id', async () => {
		const mismatching = { clean: { expect: 'fail' as const, files: MATCHING.clean.files } };
		const files = {
			...configFile(),
			...testFolder(validTest(), { clean: MATCHING.clean }),
			...testFolder(noFixme, mismatching)
		};
		await inTempDir(files, (dir) => {
			const result = runCli(['eval', 'no-todo', '--verbose'], { cwd: dir, env: KEYS });
			expect(result.exitCode).toBe(0);
			expect(result.lines).toContain('Test no-todo');
			expect(result.lines).not.toContain('Test no-fixme');
			expect(result.lines.at(-1)).toBe('1 of 1 eval(s) match.');
		});
	});

	test('counts zero evals and exits 0 for a Test with no eval folders', async () => {
		await inTempDir({ ...configFile(), ...testFolder(validTest()) }, (dir) => {
			const result = runCli(['eval'], { cwd: dir, env: KEYS });
			expect(result.exitCode).toBe(0);
			expect(result.lines.at(-1)).toBe('0 of 0 eval(s) match.');
		});
	});

	const errors: {
		name: string;
		files: Record<string, string>;
		args: string[];
		env: Record<string, string>;
		message: string;
	}[] = [
		{
			name: 'an unknown id',
			files: { ...configFile(), ...testFolder(validTest(), MATCHING) },
			args: ['eval', 'nope'],
			env: KEYS,
			message: 'Unknown test: nope'
		},
		{
			name: 'an invalid eval.yaml',
			files: {
				...configFile(),
				...testFolder(validTest()),
				'.agents/tests/no-todo/evals/bad/eval.yaml': toYaml({ expect: 'maybe' })
			},
			args: ['eval'],
			env: KEYS,
			message: '1 of 1 eval(s) invalid'
		},
		{
			name: 'a test.yaml for a newer agentests',
			files: {
				...configFile(),
				...testFolder(validTest(), MATCHING),
				'.agents/tests/next/test.yaml': toYaml({ ...validTest({ id: 'next' }), version: 2 })
			},
			args: ['eval'],
			env: KEYS,
			message:
				'1 of 2 test(s) invalid:\n.agents/tests/next/test.yaml\n' +
				'  version: 2 is newer than this package supports (1); upgrade agentests\n'
		},
		{
			name: 'a missing config',
			files: testFolder(validTest(), MATCHING),
			args: ['eval'],
			env: KEYS,
			message: 'Missing agentests.config.yaml'
		},
		{
			name: 'a missing API key',
			files: { ...configFile(), ...testFolder(validTest(), MATCHING) },
			args: ['eval'],
			env: {},
			message: 'Missing environment variable: DECISION_KEY'
		}
	];

	test.each(errors)(
		'exits 2 with Error: on stderr for $name',
		async ({ files, args, env, message }) => {
			await inTempDir(files, (dir) => {
				const result = runCli(args, { cwd: dir, env });
				expect(result.exitCode).toBe(2);
				expect(result.stderr).toStartWith('Error: ');
				expect(result.stderr).toContain(message);
			});
		}
	);

	test('works outside a Git repository', async () => {
		await inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(validTest(), MATCHING) }, (dir) => {
				expect(() => git(dir, 'rev-parse', '--git-dir')).toThrow();
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.at(-1)).toBe('3 of 3 eval(s) match.');
			})
		);
	});
});

describe('agentests eval with each', () => {
	test('a Test judging line by line exits 0 when its evals match, a blank-only source clearing', async () => {
		const byLine = validTest({ assert: [{ ...validTest().assert[0]!, each: 'line' }] });
		const evals = {
			...MATCHING,
			dirty: { expect: 'fail' as const, files: { 'src/a.ts': 'ok\n\n// TODO: finish\n' } },
			blank: { expect: 'pass' as const, files: { 'src/a.ts': '\n \n' } }
		};
		await inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(byLine, evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.at(-1)).toBe('4 of 4 eval(s) match.');
			})
		);
	});

	test('judging line by line, a file with two warning lines counts as one warning, and no line number or quote is printed', async () => {
		const byLine = validTest({ assert: [{ ...validTest().assert[0]!, each: 'line' }] });
		const evals = {
			borderline: { expect: 'pass' as const, files: { 'src/a.ts': '// TODO a\n// TODO b\n' } }
		};
		await inDecisionServer(0.5, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(byLine, evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
					'no-todo/borderline  expected pass, got pass, 1 warning(s)'
				]);
				expect(result.stdout).not.toContain('// TODO');
				expect(result.lines.at(-1)).toBe('1 of 1 eval(s) match.');
			})
		);
	});
});

describe('agentests eval with a gate', () => {
	/** `no-todo` with a FIXME assertion too, failing a source only when it holds both. */
	const gated = validTest({
		gate: [{ fail: ['no-todo', 'no-fixme'] }],
		assert: [...validTest().assert, ...noFixme.assert]
	});

	/** Runs `eval` on `gated` with the evals and the decision model failing every source that reaches it. */
	const evalGated = (evals: Parameters<typeof testFolder>[1]) =>
		inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(gated, evals) }, (dir) =>
				runCli(['eval'], { cwd: dir, env: KEYS })
			)
		);

	test('exits 0 when the gate decides each outcome as expected, counting the failures it passes as warnings', async () => {
		const result = await evalGated({
			both: { expect: 'fail', files: { 'src/a.ts': '// TODO FIXME\n' } },
			one: { expect: 'pass', files: { 'src/a.ts': '// TODO\n' } }
		});
		expect(result.exitCode).toBe(0);
		expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
			'no-todo/one  expected pass, got pass, 1 warning(s)'
		]);
		expect(result.lines.at(-1)).toBe('2 of 2 eval(s) match.');
	});

	test('exits 1 when an eval expects fail but no source meets the gate', async () => {
		const result = await evalGated({
			one: { expect: 'fail', files: { 'src/a.ts': '// TODO\n' } }
		});
		expect(result.exitCode).toBe(1);
		expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
			'no-todo/one  expected fail, got pass, 1 warning(s)'
		]);
		expect(result.lines.at(-1)).toBe('0 of 1 eval(s) match.');
	});
});

describe('agentests eval with several selectors', () => {
	test('exits 0 when the evals match: skip where no selector selects, fail and pass on what either selects', async () => {
		const selected = validTest({
			select: [
				{ id: 'sources', glob: 'src/**/*.ts' },
				{ id: 'scripts', glob: 'scripts/**/*.sh' }
			]
		});
		const evals = {
			...MATCHING,
			script: { expect: 'fail' as const, files: { 'scripts/a.sh': '# TODO: finish\n' } }
		};
		await inDecisionServer(0, (url) =>
			inTempDir({ ...configAt(url), ...testFolder(selected, evals) }, (dir) => {
				const result = runCli(['eval'], { cwd: dir, env: KEYS });
				expect(result.exitCode).toBe(0);
				expect(result.lines.at(-1)).toBe('4 of 4 eval(s) match.');
			})
		);
	});
});

describe('agentests eval with an ignore marker', () => {
	/** An eval of `no-todo` whose only file fails it and holds its marker. */
	const ignored = {
		expect: 'skip' as const,
		files: { 'src/a.ts': '// TODO\n// ignore-agentests-no-todo\n' }
	};

	test('exits 0 when an eval whose only file holds the marker of the Test expects skip, without reaching the unreachable model, printing the ignored line under --verbose', async () => {
		await inTempDir({ ...configFile(), ...testFolder(validTest(), { ignored }) }, (dir) => {
			const result = runCli(['eval', '--verbose'], { cwd: dir, env: KEYS });
			expect(result.exitCode).toBe(0);
			expect(result.lines).toContain('src/a.ts has been ignored by ignore-agentests-no-todo');
			expect(result.lines.at(-1)).toBe('1 of 1 eval(s) match.');
			const plain = runCli(['eval'], { cwd: dir, env: KEYS });
			expect(plain.exitCode).toBe(0);
			expect(plain.lines).toEqual(['1 of 1 eval(s) match.']);
		});
	});

	test('exits 1 when such an eval expects fail', async () => {
		const evals = { ignored: { ...ignored, expect: 'fail' as const } };
		await inTempDir({ ...configFile(), ...testFolder(validTest(), evals) }, (dir) => {
			const result = runCli(['eval'], { cwd: dir, env: KEYS });
			expect(result.exitCode).toBe(1);
			expect(result.lines.filter((line) => line.startsWith('no-todo/'))).toEqual([
				'no-todo/ignored  expected fail, got skip'
			]);
		});
	});
});

describe('agentests eval with an ignore marker and folders', () => {
	/** A file failing `no-todo`, holding its marker. */
	const MARKED = '// TODO\n// ignore-agentests-no-todo\n';

	test.each<[string, ReturnType<typeof validTest>, string, string]>([
		[
			'a marked file at the root, with no select, gets skip',
			validTest({ select: undefined }),
			'a.ts',
			'skip'
		],
		[
			'a marked file in a folder, with no select, gets pass on the folder',
			validTest({ select: undefined }),
			'src/a.ts',
			'pass'
		],
		[
			'a marked file two folders down, with a glob keeping folders, gets pass on the folder',
			validTest({ select: { glob: 'src/**' } }),
			'src/sub/a.ts',
			'pass'
		]
	])('%s, printing the ignored line under --verbose', async (_, definition, path, actual) => {
		const evals = { only: { expect: 'skip' as const, files: { [path]: MARKED } } };
		await inTempDir({ ...configFile(), ...testFolder(definition, evals) }, (dir) => {
			const result = runCli(['eval', '--verbose'], { cwd: dir, env: KEYS });
			expect(result.lines).toContain(`${path} has been ignored by ignore-agentests-no-todo`);
			expect(result.lines).toContain(
				`${actual === 'skip' ? '✓' : '✗'} Expected skip, got ${actual}`
			);
			expect(result.exitCode).toBe(actual === 'skip' ? 0 : 1);
			expect(result.stderr).toBe('');
			const plain = runCli(['eval'], { cwd: dir, env: KEYS });
			expect(plain.lines).toEqual([
				...(actual === 'skip' ? [] : [`no-todo/only  expected skip, got ${actual}`]),
				`${actual === 'skip' ? 1 : 0} of 1 eval(s) match.`
			]);
			expect(plain.exitCode).toBe(result.exitCode);
		});
	});
});

describe('agentests eval --report', () => {
	/** `no-todo` with its matching evals, which reach the model once, and `no-fixme` with two evals reaching it once each, one of them a mismatch. */
	const toFiles = (url: string): Record<string, string> => ({
		...configAt(url),
		...testFolder(validTest(), MATCHING),
		...testFolder(noFixme, {
			fixme: { expect: 'fail', files: { 'src/a.ts': '// FIXME\n' } },
			wrong: { expect: 'pass', files: { 'src/a.ts': '// FIXME\n' } }
		})
	});

	test('prints the Report line after the count line, summing the model calls of every Test and eval, with the exit code unchanged', async () => {
		await inDecisionServer(
			0,
			(url) =>
				inTempDir(toFiles(url), (dir) => {
					const plain = runCli(['eval'], { cwd: dir, env: KEYS });
					const reported = runCli(['eval', '--report'], { cwd: dir, env: KEYS });
					expect(plain.exitCode).toBe(1);
					expect(reported.exitCode).toBe(1);
					expect(plain.lines.at(-1)).toBe('4 of 5 eval(s) match.');
					expect(reported.stdout).toBe(
						`${plain.stdout}Report: 3 model call(s), 150 input token(s), 9 output token(s).\n`
					);
				}),
			{ input_tokens: 50, output_tokens: 3 }
		);
	});

	test('reports zero model calls when no eval reaches the model', async () => {
		const evals = { clean: MATCHING.clean, empty: MATCHING.empty };
		await inTempDir({ ...configFile(), ...testFolder(validTest(), evals) }, (dir) => {
			const result = runCli(['eval', '--report'], { cwd: dir, env: KEYS });
			expect(result.exitCode).toBe(0);
			expect(result.lines.slice(-2)).toEqual([
				'2 of 2 eval(s) match.',
				'Report: 0 model call(s), 0 input token(s), 0 output token(s).'
			]);
		});
	});

	test('eval --help names --report', async () => {
		await inTempDir({}, (dir) => {
			const result = runCli(['eval', '--help'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toContain('--report');
			expect(result.stdout).toContain('Print the model calls and tokens used.');
		});
	});
});

describe('agentests eval --verbose', () => {
	/** Each answer's usage, which makes the decisions stub answer concurrent requests out of request order. */
	const usage = { input_tokens: 50, output_tokens: 3 };

	/** Evals of `no-todo`: `dirty` with two failing files, judged at once, and `wrong`, a mismatch. */
	const EVALS = {
		clean: MATCHING.clean,
		dirty: {
			expect: 'fail' as const,
			files: { 'src/a.ts': '// TODO: a\n', 'src/b.ts': '// TODO: b\n' }
		},
		empty: MATCHING.empty,
		wrong: { expect: 'pass' as const, files: { 'src/a.ts': '// TODO\n' } }
	};

	/** What the eval prints by default: the mismatch, then the count line. */
	const RESULTS = ['no-todo/wrong  expected pass, got fail', '3 of 4 eval(s) match.'];

	/** The scope lines of one eval folder holding `count` sources besides its `eval.yaml`. */
	const scoping = (id: string, count: number): string[] => [
		`Eval ${id}`,
		`Scoping sources in .agents/tests/no-todo/evals/${id}`,
		`${count + 1} source(s) in scope`,
		`Selecting among ${count} source(s)`
	];

	/** The progress lines the eval printed before `--verbose`, before its result lines; the two failures of `dirty` print as their files finish. */
	const PROGRESS = [
		'Test no-todo',
		...scoping('clean', 2),
		'src/a.ts has been selected',
		'1 of 2 source(s) selected',
		'Asserting 1 source(s) against 1 assertion(s)',
		'0 of 1 source(s) failed, 0 more only warned',
		'✓ Expected pass, got pass',
		...scoping('dirty', 3),
		'src/a.ts has been selected',
		'src/b.ts has been selected',
		'2 of 3 source(s) selected',
		'Asserting 2 source(s) against 1 assertion(s)',
		'src/a.ts has failed no-todo',
		'src/b.ts has failed no-todo',
		'2 of 2 source(s) failed, 0 more only warned',
		'✓ Expected fail, got fail',
		...scoping('empty', 1),
		'0 of 1 source(s) selected',
		'✓ Expected skip, got skip',
		...scoping('wrong', 2),
		'src/a.ts has been selected',
		'1 of 2 source(s) selected',
		'Asserting 1 source(s) against 1 assertion(s)',
		'src/a.ts has failed no-todo',
		'1 of 1 source(s) failed, 0 more only warned',
		'✗ Expected pass, got fail'
	];

	/** One eval of `args` with a decisions stub failing everything, answering in request order, or out of it given `answers`. */
	const evalWith = (args: string[], answers?: typeof usage): Promise<ReturnType<typeof runCli>> =>
		inDecisionServer(
			0,
			(url) =>
				inTempDir({ ...configAt(url), ...testFolder(validTest(), EVALS) }, (dir) =>
					runCli(args, { cwd: dir, env: KEYS })
				),
			answers
		);

	/** Each eval's name and how the model answers it: in request order, or out of it; each one twice. */
	const ORDERS: [string, typeof usage | undefined][] = [
		['in request order', undefined],
		['out of request order', usage],
		['in request order, a second time', undefined],
		['out of request order, a second time', usage]
	];

	test.each(ORDERS)(
		'without it, prints exactly the mismatch and the count line, the same bytes on every eval: %s',
		async (_, answers) => {
			const result = await evalWith(['eval'], answers);
			expect(result.stdout).toBe(`${RESULTS.join('\n')}\n`);
			expect(result.stderr).toBe('');
			expect(result.exitCode).toBe(1);
		}
	);

	test.each(ORDERS.slice(0, 2))(
		'with it, prints the progress lines the eval printed before the flag, then the same result lines, with the same exit code: %s',
		async (_, answers) => {
			const result = await evalWith(['eval', '--verbose'], answers);
			expect(result.lines.slice(-RESULTS.length)).toEqual(RESULTS);
			expect(result.lines.slice(0, 15)).toEqual(PROGRESS.slice(0, 15));
			expect(result.lines.slice(0, -RESULTS.length).sort()).toEqual([...PROGRESS].sort());
			expect(result.stderr).toBe('');
			expect(result.exitCode).toBe(1);
		}
	);

	test('with --report, the Report line still comes last', async () => {
		const result = await evalWith(['eval', '--verbose', '--report'], usage);
		expect(result.lines.slice(-RESULTS.length - 1)).toEqual([
			...RESULTS,
			'Report: 3 model call(s), 150 input token(s), 9 output token(s).'
		]);
		expect(result.lines).toHaveLength(PROGRESS.length + RESULTS.length + 1);
	});

	test('eval --help names --verbose', async () => {
		await inTempDir({}, (dir) => {
			const result = runCli(['eval', '--help'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toContain('--verbose  Also print progress lines as it works.');
		});
	});
});
