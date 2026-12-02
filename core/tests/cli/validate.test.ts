import { describe, expect, test } from 'bun:test';
import { runCli } from '../helpers/cli.ts';
import { configFile, testFolder, toYaml, validConfig, validTest } from '../helpers/fixtures.ts';
import { inTempDir } from '../helpers/temp.ts';

/** Two valid Tests. */
const twoTests = {
	...testFolder(validTest()),
	...testFolder(validTest({ id: 'no-fixme', title: 'No FIXME' }))
};

/** A Test with two problems: a duplicate assertion id and an invalid regular expression. */
const broken = testFolder(
	validTest({
		id: 'broken',
		assert: [
			{ id: 'dup', description: 'First.', error: 'First.', grep: '(', each: 'file' },
			{ id: 'dup', description: 'Second.', error: 'Second.', grep: 'TODO', each: 'file' }
		]
	})
);

/** A config whose decision URL is plain HTTP on a remote host. */
const badConfig = configFile({
	decision: { ...validConfig().decision, url: 'http://decision.invalid/v1' }
});

/** The evals folder of the Test `no-todo`. */
const EVALS = '.agents/tests/no-todo/evals';

/** Two valid evals of `no-todo`. */
const twoEvals = {
	clean: { expect: 'pass' as const, files: { 'src/a.ts': 'ok' } },
	dirty: { expect: 'fail' as const, files: { 'src/a.ts': '// TODO' } }
};

/** An eval of `no-todo` whose expect is not an outcome. */
const badEval = { [`${EVALS}/odd/eval.yaml`]: 'expect: maybe\n' };

/** An eval folder of `no-todo` with no eval.yaml. */
const bareEval = { [`${EVALS}/bare/src/a.ts`]: 'ok' };

describe('validate', () => {
	test('exits 0 and counts the Tests when the config and every Test are valid', async () => {
		await inTempDir({ ...configFile(), ...twoTests }, (dir) => {
			const { exitCode, lines, stderr } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 2 test(s) valid.']);
			expect(stderr).toBe('');
			expect(exitCode).toBe(0);
		});
	});

	test('validates only the Test an id names', async () => {
		await inTempDir({ ...configFile(), ...twoTests, ...broken }, (dir) => {
			const { exitCode, lines } = runCli(['validate', 'no-fixme'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 listing each invalid Test file with each of its problems', async () => {
		const files = {
			...configFile(),
			...twoTests,
			...broken,
			'.agents/tests/renamed/test.yaml': toYaml(validTest())
		};
		await inTempDir(files, (dir) => {
			const { exitCode, stderr, lines } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(lines).toEqual([]);
			expect(stderr).toStartWith('Error: 2 of 4 test(s) invalid:\n');
			expect(stderr).toContain(
				'.agents/tests/broken/test.yaml\n' +
					'  assert.1.id: Duplicate assertion id\n' +
					'  assert.0.grep: Invalid regular expression\n'
			);
			expect(stderr).toContain(
				'.agents/tests/renamed/test.yaml\n  id: Must match the folder name "renamed"\n'
			);
			expect(stderr).not.toContain('no-todo/test.yaml');
			expect(stderr).not.toContain('no-fixme/test.yaml');
		});
	});

	test.each([
		['invalid', badConfig, 'decision.url: Expected HTTPS or HTTP localhost'],
		['missing', {}, 'Missing agentests.config.yaml; run `agentests init`']
	])('reports an %s config together with the invalid Tests', async (_, config, problem) => {
		await inTempDir({ ...config, ...twoTests, ...broken }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toStartWith(
				`Error: config and 1 of 3 test(s) invalid:\nagentests.config.yaml\n  ${problem}`
			);
			expect(stderr).toContain('.agents/tests/broken/test.yaml\n');
		});
	});

	test('reports an invalid config alone when every Test is valid', async () => {
		await inTempDir({ ...badConfig, ...twoTests }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toBe(
				'Error: config invalid:\nagentests.config.yaml\n' +
					'  decision.url: Expected HTTPS or HTTP localhost without credentials, query, or fragment\n'
			);
		});
	});

	test('needs no keys in the environment', async () => {
		await inTempDir({ ...configFile(), ...testFolder(validTest()) }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir, env: {} });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 0 with the same success line when every eval is valid', async () => {
		await inTempDir({ ...configFile(), ...testFolder(validTest(), twoEvals) }, (dir) => {
			const { exitCode, lines, stderr } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(stderr).toBe('');
			expect(exitCode).toBe(0);
		});
	});

	test.each([
		[
			'an invalid eval.yaml',
			badEval,
			`${EVALS}/odd/eval.yaml\n  expect: Expected pass, fail, or skip\n`
		],
		['an eval folder with no eval.yaml', bareEval, `${EVALS}/bare/eval.yaml\n  Missing eval.yaml\n`]
	])('exits 2 listing %s with its path and problem', async (_, evalFiles, listing) => {
		const files = { ...configFile(), ...testFolder(validTest(), twoEvals), ...evalFiles };
		await inTempDir(files, (dir) => {
			const { exitCode, stderr, lines } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(lines).toEqual([]);
			expect(stderr).toBe(`Error: 1 of 3 eval(s) invalid:\n${listing}`);
		});
	});

	test('lists an invalid Test and an invalid eval together', async () => {
		const files = {
			...configFile(),
			...testFolder(validTest(), twoEvals),
			...badEval,
			...bareEval,
			...broken
		};
		await inTempDir(files, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toBe(
				'Error: 1 of 2 test(s) and 2 of 4 eval(s) invalid:\n' +
					'.agents/tests/broken/test.yaml\n' +
					'  assert.1.id: Duplicate assertion id\n' +
					'  assert.0.grep: Invalid regular expression\n' +
					`${EVALS}/bare/eval.yaml\n  Missing eval.yaml\n` +
					`${EVALS}/odd/eval.yaml\n  expect: Expected pass, fail, or skip\n`
			);
		});
	});

	test('does not check the evals of a Test whose test.yaml is invalid', async () => {
		const files = {
			...configFile(),
			...broken,
			'.agents/tests/broken/evals/odd/eval.yaml': 'expect: maybe\n'
		};
		await inTempDir(files, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toStartWith('Error: 1 of 1 test(s) invalid:\n');
			expect(stderr).not.toContain('eval');
		});
	});

	test('validate <id> ignores the broken evals of another Test', async () => {
		const files = { ...configFile(), ...twoTests, ...badEval };
		await inTempDir(files, (dir) => {
			const { exitCode, lines, stderr } = runCli(['validate', 'no-fixme'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(stderr).toBe('');
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 on an id that names no Test', async () => {
		await inTempDir({ ...configFile(), ...twoTests }, (dir) => {
			const { exitCode, stderr, lines } = runCli(['validate', 'missing'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toBe('Error: Unknown test: missing\n');
			expect(lines).toEqual([]);
		});
	});
});

describe('validate with each', () => {
	test('accepts each: line and each: file, and an assertion without each', async () => {
		const base = validTest();
		const assertion = base.assert[0]!;
		const tests = {
			...testFolder({ ...base, id: 'by-line', assert: [{ ...assertion, each: 'line' }] }),
			...testFolder({ ...base, id: 'by-file', assert: [{ ...assertion, each: 'file' }] }),
			// toYaml leaves an undefined field out, so this test.yaml has no each.
			...testFolder({
				...base,
				id: 'by-default',
				assert: [{ ...assertion, each: undefined as unknown as 'line' }]
			})
		};
		await inTempDir({ ...configFile(), ...tests }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 3 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 naming an each that is neither line nor file', async () => {
		const base = validTest();
		const wrong = testFolder({
			...base,
			assert: [{ ...base.assert[0]!, each: 'lines' as 'line' }]
		});
		await inTempDir({ ...configFile(), ...wrong }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toContain('\n  assert.0.each: Expected line or file\n');
		});
	});
});

describe('validate with assumes', () => {
	test('accepts assumes on the Test and on an assertion', async () => {
		const base = validTest({ assumes: 'The team ships from main.' });
		const assumed = testFolder({
			...base,
			assert: [{ ...base.assert[0]!, assumes: 'Work is tracked in the issue tracker.' }]
		});
		await inTempDir({ ...configFile(), ...assumed }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 naming a blank assumes on the Test and on an assertion', async () => {
		const base = validTest({ assumes: ' ' });
		const blank = testFolder({ ...base, assert: [{ ...base.assert[0]!, assumes: '' }] });
		await inTempDir({ ...configFile(), ...blank }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toContain('\n  assumes: Must not be blank\n');
			expect(stderr).toContain('\n  assert.0.assumes: Must not be blank\n');
		});
	});
});

describe('validate with a gate', () => {
	test('accepts a gate naming the assertions of its Test', async () => {
		const gated = testFolder(validTest({ gate: [{ fail: 'no-todo' }] }));
		await inTempDir({ ...configFile(), ...gated }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 naming a gate id that is no assertion of the Test', async () => {
		const gated = testFolder(validTest({ gate: [{ warn: ['no-todo', 'no-fixme'] }] }));
		await inTempDir({ ...configFile(), ...gated }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toContain(
				'.agents/tests/no-todo/test.yaml\n  gate.0.warn.1: Unknown assertion id\n'
			);
		});
	});
});

describe('validate with several selectors', () => {
	test('accepts a list of selectors beside a Test that keeps one map of filters', async () => {
		const tests = {
			...testFolder(validTest()),
			...testFolder(
				validTest({
					id: 'brand-voice',
					select: [
						{ id: 'content', glob: 'content/**/*.md' },
						{ id: 'emails', glob: 'emails/**/*.md' }
					]
				})
			)
		};
		await inTempDir({ ...configFile(), ...tests }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 2 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 naming an empty list, a selector with only an id, and a duplicate selector id', async () => {
		const tests = {
			...testFolder(validTest({ id: 'empty', select: [] })),
			...testFolder(validTest({ id: 'bare', select: [{ id: 'content' }] })),
			...testFolder(
				validTest({
					id: 'twice',
					select: [
						{ id: 'content', glob: 'content/**' },
						{ id: 'content', glob: 'emails/**' }
					]
				})
			)
		};
		await inTempDir({ ...configFile(), ...tests }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toContain(
				'.agents/tests/empty/test.yaml\n  select: Expected a nonempty list of selectors\n'
			);
			expect(stderr).toContain(
				'.agents/tests/bare/test.yaml\n  select.0: Requires glob, grep, count, or decide\n'
			);
			expect(stderr).toContain(
				'.agents/tests/twice/test.yaml\n  select.1.id: Duplicate selector id\n'
			);
		});
	});
});

describe('validate with count', () => {
	test('exits 0 for a Test that counts, in select and on its assertions', async () => {
		const counted = validTest({
			id: 'counted',
			select: { glob: 'docs/**', count: { lines: { min: 1 } } },
			assert: [
				{
					id: 'few-todos',
					description: 'A file holds at most three TODO markers.',
					error: 'Resolve the TODOs.',
					each: 'file',
					count: { lines: { max: 200 }, mentions: { word: 'TODO', max: 3 } }
				}
			]
		});
		await inTempDir({ ...configFile(), ...testFolder(counted) }, (dir) => {
			const { exitCode, lines } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(exitCode).toBe(0);
		});
	});

	test('exits 2 naming bounds that conflict, a grep beside a count, and count.lines judged line by line', async () => {
		const assertion = { id: 'sized', description: 'Sized.', error: 'Resize it.' };
		const tests = {
			...testFolder(
				validTest({
					id: 'bounds',
					assert: [{ ...assertion, each: 'file', count: { words: { min: 5, max: 4 } } }]
				})
			),
			...testFolder(
				validTest({
					id: 'gated',
					assert: [{ ...assertion, each: 'file', grep: 'TODO', count: { words: { max: 4 } } }]
				})
			),
			...testFolder(
				validTest({
					id: 'lined',
					assert: [{ ...assertion, each: 'line', count: { lines: { max: 1 } } }]
				})
			)
		};
		await inTempDir({ ...configFile(), ...tests }, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(exitCode).toBe(2);
			expect(stderr).toContain(
				'.agents/tests/bounds/test.yaml\n  assert.0.count.words.min: Must not exceed max (4)\n'
			);
			expect(stderr).toContain(
				'.agents/tests/gated/test.yaml\n  assert.0.grep: Not allowed with count, which judges without the model; count a pattern with count.mentions\n'
			);
			expect(stderr).toContain(
				'.agents/tests/lined/test.yaml\n  assert.0.count.lines: Not allowed with each: line, where every input is one line; set each: file\n'
			);
		});
	});
});

/** The folder of a Test `next` whose test.yaml holds the `version` given, without one when undefined. */
const versioned = (version: unknown): Record<string, string> => ({
	'.agents/tests/next/test.yaml': toYaml({ ...validTest({ id: 'next', title: 'Next' }), version })
});

describe('validate a test.yaml version', () => {
	test.each([
		['newer', 2, 'version: 2 is newer than this package supports (1); upgrade agentests'],
		['far newer', 99, 'version: 99 is newer than this package supports (1); upgrade agentests'],
		['zero', 0, 'version: Must be at least 1, e.g. `version: 1`'],
		['negative', -1, 'version: Must be at least 1, e.g. `version: 1`'],
		['missing', undefined, 'version: Required as an integer, e.g. `version: 1`'],
		['fractional', 1.5, 'version: Required as an integer, e.g. `version: 1`'],
		['text', '1', 'version: Required as an integer, e.g. `version: 1`'],
		['null', null, 'version: Required as an integer, e.g. `version: 1`']
	])(
		'a %s version exits 2 with that one problem, the other Tests valid',
		async (_name, version, problem) => {
			await inTempDir({ ...configFile(), ...twoTests, ...versioned(version) }, (dir) => {
				const { exitCode, lines, stderr } = runCli(['validate'], { cwd: dir });
				expect(stderr).toBe(
					`Error: 1 of 3 test(s) invalid:\n.agents/tests/next/test.yaml\n  ${problem}\n`
				);
				expect(lines).toEqual([]);
				expect(exitCode).toBe(2);
			});
		}
	);

	test('a newer version is reported alone, its other problems and its evals left unread', async () => {
		const files = {
			...configFile(),
			'.agents/tests/next/test.yaml': toYaml({
				...validTest({ id: 'next', title: 'Next' }),
				version: 2,
				gate: [{ fail: 'unknown' }],
				owner: 'me'
			}),
			'.agents/tests/next/evals/odd/eval.yaml': 'expect: maybe\n'
		};
		await inTempDir(files, (dir) => {
			const { exitCode, stderr } = runCli(['validate'], { cwd: dir });
			expect(stderr).toBe(
				'Error: 1 of 1 test(s) invalid:\n.agents/tests/next/test.yaml\n' +
					'  version: 2 is newer than this package supports (1); upgrade agentests\n'
			);
			expect(exitCode).toBe(2);
		});
	});

	test('version 1, the format the package on npm reads, validates', async () => {
		await inTempDir({ ...configFile(), ...versioned(1) }, (dir) => {
			const { exitCode, lines, stderr } = runCli(['validate'], { cwd: dir });
			expect(lines).toEqual(['Config and 1 test(s) valid.']);
			expect(stderr).toBe('');
			expect(exitCode).toBe(0);
		});
	});
});
