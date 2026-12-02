import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	NEW_TEST_PROMPT,
	toCompilePrompt,
	toRulePrompt
} from '../../cli/commands/compile/prompts.ts';
import {
	COUNT_EXAMPLE,
	COUNT_RULES,
	EACH_EXAMPLE,
	EXAMPLE,
	GATE_EXAMPLE,
	SELECTORS_EXAMPLE,
	toSteps
} from '../../cli/commands/compile/sections.ts';
import { parseTest } from '../../src/loader/index.ts';
import { runCli } from '../helpers/cli.ts';
import { inDecisionServer } from '../helpers/decisions.ts';
import { ENV, configFile, testFolder, validConfig, validTest } from '../helpers/fixtures.ts';
import { inTempDir } from '../helpers/temp.ts';
import type { AgentTestDefinition } from '../../src/loader/types.ts';

const RULE = '# No TODO\n\nSource files under `src/` hold no TODO comments.\n\nExceptions: none.\n';

/** Keeps `.agents/tests/` present without any Test in it. */
const EMPTY_TESTS = { '.agents/tests/.keep': '' };

/** The numbered step lines of a prompt, in order. */
const toStepLines = (prompt: string): string[] =>
	prompt.split('\n').filter((line) => /^\d+\. /.test(line));

describe('compile command', () => {
	test('with a TEST.md, prints the compile prompt for that rule and exits 0', async () => {
		await inTempDir(testFolder(validTest(), {}, RULE), (dir) => {
			const result = runCli(['compile', 'no-todo'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toBe(`${toCompilePrompt('no-todo', RULE)}\n`);
		});
	});

	test('the compile prompt holds the rule verbatim and names the id', async () => {
		await inTempDir(testFolder(validTest(), {}, RULE), (dir) => {
			const { stdout } = runCli(['compile', 'no-todo'], { cwd: dir });
			expect(stdout).toContain(RULE);
			expect(stdout).toContain('# Compile the agentests Test `no-todo`');
			expect(stdout).toContain('`.agents/tests/no-todo/test.yaml`');
		});
	});

	test('the compile prompt names the validate and eval commands with npx, never bunx or bun run', async () => {
		await inTempDir(testFolder(validTest(), {}, RULE), (dir) => {
			const { stdout } = runCli(['compile', 'no-todo'], { cwd: dir });
			expect(stdout).toContain('`npx agentests validate no-todo`');
			expect(stdout).toContain('`npx agentests eval no-todo`');
			expect(stdout).not.toContain('bunx');
			expect(stdout).not.toContain('bun run');
		});
	});

	test('a rule holding a code fence is quoted in a longer fence', async () => {
		const rule = '# No TODO\n\n```ts\n// TODO\n```\n';
		await inTempDir(testFolder(validTest(), {}, rule), (dir) => {
			const { stdout } = runCli(['compile', 'no-todo'], { cwd: dir });
			expect(stdout).toContain(`\`\`\`\`markdown\n${rule}\`\`\`\`\n`);
		});
	});

	test('the same input prints identical output twice', async () => {
		await inTempDir(testFolder(validTest(), {}, RULE), (dir) => {
			const first = runCli(['compile', 'no-todo'], { cwd: dir });
			const second = runCli(['compile', 'no-todo'], { cwd: dir });
			expect(second.stdout).toBe(first.stdout);
		});
	});

	test('without an id, prints the new-Test prompt and exits 0', async () => {
		await inTempDir(EMPTY_TESTS, (dir) => {
			const result = runCli(['compile'], { cwd: dir });
			expect(result.exitCode).toBe(0);
			expect(result.stdout).toBe(`${NEW_TEST_PROMPT}\n`);
		});
	});

	const missingRules: [string, Record<string, string>][] = [
		['no Test folder', EMPTY_TESTS],
		['a Test folder without TEST.md', testFolder(validTest())],
		['an empty TEST.md', testFolder(validTest(), {}, '')],
		['a blank TEST.md', testFolder(validTest(), {}, '  \n\t\n')]
	];

	test.each(missingRules)(
		'with %s, prints the write-the-rule prompt naming the id',
		async (_, files) => {
			await inTempDir(files, (dir) => {
				const result = runCli(['compile', 'no-todo'], { cwd: dir });
				expect(result.exitCode).toBe(0);
				expect(result.stdout).toBe(`${toRulePrompt('no-todo')}\n`);
				expect(result.stdout).toContain('`.agents/tests/no-todo/TEST.md`');
			});
		}
	);

	const invalidIds = ['No-Todo', 'no_todo', 'no--todo', 'no-todo-', 'no todo', '../x'];

	test.each(invalidIds)('an id that is not lowercase kebab-case (%p) exits 2', async (id) => {
		const files = { ...EMPTY_TESTS, '.agents/x/TEST.md': RULE };
		await inTempDir(files, (dir) => {
			const result = runCli(['compile', id], { cwd: dir });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toContain('Invalid test id');
			expect(result.stdout).not.toContain(RULE);
		});
	});

	const folderlessArgs: [string[]][] = [[[]], [['no-todo']]];

	test.each(folderlessArgs)('without a .agents/tests folder, exits 2 (args %p)', async (args) => {
		await inTempDir({ 'src/a.ts': '// TODO\n' }, (dir) => {
			const result = runCli(['compile', ...args], { cwd: dir });
			expect(result.exitCode).toBe(2);
			expect(result.stderr).toContain('No .agents/tests/ folder');
			expect(result.stdout.trim()).toBe('');
		});
	});

	test('needs no config file and no API keys', async () => {
		await inTempDir(testFolder(validTest(), {}, RULE), (dir) => {
			const result = runCli(['compile', 'no-todo'], { cwd: dir, env: {} });
			expect(result.exitCode).toBe(0);
			expect(result.stderr).toBe('');
			expect(result.stdout).toContain(RULE);
		});
	});
});

describe('compile prompts', () => {
	test('toSteps numbers the steps 1 to n in order', () => {
		expect(toSteps(['First.', 'Second.', 'Third.'])).toBe(
			'## Steps\n\n1. First.\n2. Second.\n3. Third.'
		);
	});

	test('toCompilePrompt quotes the rule verbatim, adding the final line break it lacks', () => {
		const prompt = toCompilePrompt('no-todo', '# No TODO\n\nNo TODO.');
		expect(prompt).toContain('```markdown\n# No TODO\n\nNo TODO.\n```');
		expect(toCompilePrompt('no-todo', RULE)).toContain(`\`\`\`markdown\n${RULE}\`\`\``);
	});

	const fences: [string, string, string][] = [
		['no backticks', 'No TODO.\n', '```'],
		['inline code', 'No `TODO`.\n', '```'],
		['a three-backtick fence', '```ts\n// TODO\n```\n', '````'],
		['a five-backtick fence', '`````\nx\n`````\n', '``````']
	];

	test.each(fences)(
		'toCompilePrompt quotes a rule with %s in a fence it cannot close',
		(_, rule, fence) => {
			expect(toCompilePrompt('no-todo', rule)).toContain(`\n${fence}markdown\n${rule}${fence}\n`);
		}
	);

	test('toCompilePrompt names the id and its validate and eval steps, numbered in order', () => {
		const prompt = toCompilePrompt('user-text-french', RULE);
		expect(prompt).toContain('# Compile the agentests Test `user-text-french`');
		const steps = toStepLines(prompt);
		expect(steps.map((line) => line.split('.')[0])).toEqual([
			'1',
			'2',
			'3',
			'4',
			'5',
			'6',
			'7',
			'8',
			'9'
		]);
		expect(steps[6]).toContain('`npx agentests validate user-text-french`');
		expect(steps[7]).toContain('`npx agentests eval user-text-french`');
	});

	test('toCompilePrompt has the agent keep the rule in one domain and split it into properties before writing test.yaml', () => {
		const steps = toStepLines(toCompilePrompt('no-todo', RULE));
		expect(steps[1]).toContain('Check that the rule stays in one domain');
		expect(steps[1]).toContain('write no Test that covers them all');
		expect(steps[3]).toContain('one for each part that could fail on its own');
		expect(steps[3]).toContain('so no obligation is dropped');
		expect(steps[3]).toContain(
			'Note each exception and legitimate alternative the rule allows, which must never fail.'
		);
		expect(steps[4]).toContain('Write `test.yaml`');
		expect(steps[5]).toContain(
			'for each assertion one that breaks that assertion alone, expecting `fail`, or with a `gate`, `pass` with a warning unless one of its conditions holds on it; with a `gate`, a `fail` for each of its conditions;'
		);
		expect(steps[5]).toContain(
			'one for each exception and legitimate alternative, expecting `pass`, or `skip` when `select` leaves it out and the eval holds nothing else it selects;'
		);
		expect(steps[5]).not.toContain('a `fail` that breaks that assertion alone');
		expect(steps[8]).toContain('the assertions that check each obligation of the rule');
	});

	test('the evals the compile prompt asks for get the outcomes it states, under every gate shape it teaches, with no model call', async () => {
		/** An assertion that fails a file holding `word`, judged by a count alone. */
		const without = (word: string): AgentTestDefinition['assert'][number] => ({
			id: `no-${word.toLowerCase()}`,
			description: `The file holds no ${word}.`,
			error: `Remove the ${word}.`,
			each: 'file',
			count: { mentions: { word, max: 0 } }
		});
		const assert = [without('TODO'), without('FIXME'), without('HACK')];
		const gates: [string, AgentTestDefinition['gate']][] = [
			['no-gate', undefined],
			['fail-pair', [{ fail: ['no-todo', 'no-fixme'] }]],
			['count-fail', [{ count: { fail: 2 } }]],
			['warn-pair', [{ warn: ['no-todo', 'no-fixme'] }]],
			['count-warn', [{ count: { warn: 2 } }]],
			['nested', [{ fail: 'no-todo', or: [{ warn: 'no-fixme' }, { warn: 'no-hack' }] }]]
		];
		const files: Record<string, string> = {};
		for (const [id, gate] of gates) {
			const alone = gate === undefined ? ('fail' as const) : ('pass' as const);
			const evals = {
				'todo-alone': { expect: alone, files: { 'src/a.ts': 'TODO\n' } },
				'fixme-alone': { expect: alone, files: { 'src/a.ts': 'FIXME\n' } },
				'gate-condition': { expect: 'fail' as const, files: { 'src/a.ts': 'TODO FIXME\n' } },
				clean: { expect: 'pass' as const, files: { 'src/a.ts': 'ok\n' } },
				'exempt-only': { expect: 'skip' as const, files: { 'legal/terms.ts': 'TODO\n' } },
				'exempt-and-selected': {
					expect: 'pass' as const,
					files: { 'legal/terms.ts': 'TODO\n', 'src/a.ts': 'ok\n' }
				}
			};
			Object.assign(files, testFolder(validTest({ id, assert, gate }), evals));
		}
		const allowed = validTest({
			id: 'allowed-form',
			assert: [
				{
					id: 'no-bare-todo',
					description: 'Every TODO names its ticket.',
					error: 'Name the ticket, as TODO(#12).',
					each: 'file',
					count: { mentions: { pattern: 'TODO(?!\\(#\\d+\\))', max: 0 } }
				},
				{
					id: 'no-guarantee',
					description: 'The text makes no promise of a result.',
					error: 'Describe the typical result.',
					grep: '[Gg]uarantee',
					each: 'file'
				}
			]
		});
		const allowedEvals = {
			'ticketed-todo': { expect: 'pass' as const, files: { 'src/a.ts': 'TODO(#12)\n' } },
			'bare-todo': { expect: 'fail' as const, files: { 'src/a.ts': 'TODO\n' } }
		};
		Object.assign(files, testFolder(allowed, allowedEvals));
		await inDecisionServer(0, (url) =>
			inTempDir(
				{ ...configFile({ decision: { ...validConfig().decision, url } }), ...files },
				(dir) => {
					const result = runCli(['eval', '--report'], {
						cwd: dir,
						env: ENV as Record<string, string>
					});
					expect(result.exitCode).toBe(0);
					expect(result.lines.slice(-2)).toEqual([
						'38 of 38 eval(s) match.',
						'Report: 0 model call(s), 0 input token(s), 0 output token(s).'
					]);
				}
			)
		);
	});

	test('toCompilePrompt teaches one property per assertion and a description that is concrete, short, and stands alone', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('## One property per assertion');
		expect(prompt).toContain('A Test checks one domain through many small questions');
		expect(prompt).toContain('never with a repeated check, padding, or several conditions in one');
		expect(prompt).toContain('if two parts could fail independently, split them');
		expect(prompt).toContain('it names the subject and what it must or must not hold');
		expect(prompt).toContain('with no double negative');
		expect(prompt).toContain('the model sees neither the rule nor the other assertions');
		expect(prompt).toContain('never refers to another assertion');
		expect(prompt).toContain('the model does not count, compute, or compare dates reliably');
		expect(prompt).toContain(
			'write a `count` to count lines, words, chars, or mentions of a word or pattern, and say in your report when the rule needs any other count, such as the refund options a reply offers'
		);
		expect(prompt).toContain(
			'An exception or a legitimate alternative the rule allows must never fail: leave it out with `select`, which skips it, or with the `grep` that gates the model, which clears it'
		);
		expect(prompt).toContain(
			'else add it as a clause of the `description` of each assertion it applies to'
		);
		expect(prompt).toContain(
			'An assertion with a `count` sends its `description` to no model and takes no `grep`, so its exception goes in `select` or in what its `count` counts'
		);
		expect(prompt).not.toContain('in a sentence of the `description`');
		expect(prompt).not.toContain('in its own narrower assertion');
		expect(prompt).toContain('never move them to make one eval match');
	});

	test('toRulePrompt names the id, its TEST.md, and the compile command for it', () => {
		const prompt = toRulePrompt('user-text-french');
		expect(prompt).toContain('# Write the rule of the agentests Test `user-text-french`');
		expect(prompt).toContain('`.agents/tests/user-text-french/TEST.md` is missing or blank');
		const steps = toStepLines(prompt);
		expect(steps.map((line) => line.split('.')[0])).toEqual(['1', '2', '3', '4', '5']);
		expect(steps[3]).toContain('with one rule, in one domain');
		expect(steps[4]).toContain('`npx agentests compile user-text-french`');
	});

	test('NEW_TEST_PROMPT names a new Test with the <id> placeholder', () => {
		expect(NEW_TEST_PROMPT).toContain('# Write the rule of a new agentests Test');
		const steps = toStepLines(NEW_TEST_PROMPT);
		expect(steps.map((line) => line.split('.')[0])).toEqual(['1', '2', '3', '4', '5']);
		expect(steps[2]).toContain('Choose an id, `<id>` below');
		expect(steps[3]).toContain('`.agents/tests/<id>/TEST.md`');
		expect(steps[3]).toContain('each part of the request in another domain');
		expect(steps[4]).toContain('`npx agentests compile <id>`');
	});

	test('the example test.yaml in the compile prompt is a valid Test whose descriptions are the statements', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const definition = parseTest(yaml);
		expect(definition.assert.map(({ description }) => description)).toEqual([
			'No response includes a stack trace.',
			'No response includes an SQL query.',
			'No response includes a server file path.',
			'No response names an internal host or address.'
		]);
	});

	test('toCompilePrompt teaches the warn and fail thresholds with their defaults and the failure score', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('`thresholds` is optional, with `warn` and `fail`');
		expect(prompt).toContain('defaults to 0.25 and 0.75');
		expect(prompt).toContain('one minus that score is the failure score');
		expect(prompt).toContain('a warning is printed but fails neither the Test nor an eval');
		expect(prompt).not.toContain('0.5');
	});

	test('toCompilePrompt teaches the optional gate, judged per source, and how its keys hold', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('`gate` is optional: a nonempty list of conditions');
		expect(prompt).toContain('Without a `gate`, one failing assertion fails the Test');
		expect(prompt).toContain('It is judged on each source on its own');
		expect(prompt).toContain('`warn` when each one warns or fails');
		expect(prompt).toContain(
			'`count` when at least `fail` assertions fail and at least `warn` warn or fail'
		);
		expect(prompt).toContain('On a source the gate passes, failures are printed as warnings');
		expect(prompt).toContain(GATE_EXAMPLE);
		expect(prompt).toContain(
			'`fail` when the Test fails (without a `gate`, on any failing assertion)'
		);
	});

	test('the gate in the compile prompt is a valid gate of the example test.yaml', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const gate = GATE_EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		expect(parseTest(`${yaml}${gate}`).gate).toEqual([
			{ fail: ['no-stack-trace', 'no-sql'] },
			{ count: { warn: 3 } }
		]);
	});

	test('toCompilePrompt teaches the optional assumes on the Test and on an assertion, which run and eval do not read', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('`assumes` is optional, at the top level and on any assertion');
		expect(prompt).toContain('what must stay true for the Test, or that assertion, to be viable');
		expect(prompt).toContain('leave it out rather than guess');
		expect(prompt).toContain('`run` and `eval` do not read it');
		expect(prompt).toContain(EXAMPLE);
	});

	test('the example test.yaml in the compile prompt carries assumes on the Test and on one assertion', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const definition = parseTest(yaml);
		expect(definition.assumes).toBe(
			'Clients outside the company receive the error responses of these routes.'
		);
		expect(definition.assert.map(({ assumes }) => assumes)).toEqual([
			undefined,
			undefined,
			undefined,
			'Internal hosts end in .internal or use a private address.'
		]);
	});

	test('toCompilePrompt teaches each: line as the default, its model calls, and when to write each: file', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('an optional `each`, `line` (the default) or `file`');
		expect(prompt).toContain(
			'each line it matches, or every such line without a `grep`, is one model call'
		);
		expect(prompt).toContain('blank lines are skipped, and an empty file clears');
		expect(prompt).toContain("The source's outcome on the assertion is its worst line");
		expect(prompt).toContain('one call per source at most');
		expect(prompt).toContain('Write `each: file` when the `description` needs more than one line');
		expect(prompt).toContain('each line with `each: line`, so the pattern cannot span lines');
		expect(prompt).toContain('`decide` on its whole content');
		expect(prompt).toContain(EACH_EXAMPLE);
	});

	test('the example test.yaml judges line by line, and the each: file example is a valid assertion of it', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const assertion = EACH_EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		expect(parseTest(yaml).assert.map(({ each }) => each)).toEqual([
			'line',
			'line',
			'line',
			'line'
		]);
		const [last] = parseTest(`${yaml}${assertion}`).assert.slice(-1);
		expect(last).toEqual({
			id: 'doc-matches-code',
			description: 'Every function with a doc comment does what that comment states.',
			error: 'Update the comment or the code.',
			each: 'file'
		});
	});

	test('toCompilePrompt teaches a select as one map or a list of selectors, when to write a list, and what its decides cost', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain(
			'or a nonempty list of selectors, each with an `id` (kebab-case, unique among the selectors)'
		);
		expect(prompt).toContain(
			'A list of selectors keeps a source that passes every filter of at least one selector, and inspects it once'
		);
		expect(prompt).toContain('Keep one map when one set of filters picks every source');
		expect(prompt).toContain(
			'Write a list of selectors only when the places the rule covers need different filters'
		);
		expect(prompt).toContain(
			'costs one model call per criterion, one for text and one per item for a list'
		);
		expect(prompt).toContain('none when a selector without `decide` keeps the source');
		expect(prompt).toContain('a `decide` several selectors share asked once');
		expect(prompt).toContain(SELECTORS_EXAMPLE);
	});

	test('the example test.yaml keeps one map, and the selectors example is a valid select of it', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const selectors = SELECTORS_EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		expect(parseTest(yaml).select).toEqual({ glob: 'src/routes/**/*.ts' });
		const replaced = yaml.replace("select:\n  glob: 'src/routes/**/*.ts'\n", selectors);
		expect(parseTest(replaced).select).toEqual([
			{ id: 'content', glob: 'content/**/*.md' },
			{ id: 'priced-emails', glob: 'emails/**/*.md', grep: '\\$|€|[Pp]rice' }
		]);
	});

	test('toCompilePrompt teaches count: its units and bounds, that it judges with no model call, whatever the thresholds, and when to write it', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain('an optional `grep`, an optional `count`, and an optional `each`');
		expect(prompt).toContain(
			'`count` is a map of at least one of `lines`, `words`, `chars`, and `mentions`'
		);
		expect(prompt).toContain('`mentions` also takes one of `word`');
		expect(prompt).toContain(
			'An assertion with a `count` takes no `grep`, and its `count.lines` needs `each: file`'
		);
		expect(prompt).toContain(
			'An assertion with a `count` is judged by it alone, with no model call'
		);
		expect(prompt).toContain('one breaking a bound fails, whatever the thresholds');
		expect(prompt).toContain('is never sent to the model');
		expect(prompt).toContain('the `count` of a gate counts assertions');
		expect(prompt).toContain('a map with at least one of `glob`, `grep`, `count`, `decide`');
		expect(prompt).toContain('`glob`, `grep`, and `count` are local and free');
		expect(prompt).toContain(COUNT_EXAMPLE);
	});

	test('toCompilePrompt names all four select filters for a selector of a list too, and the loader takes a selector with only a count', () => {
		const prompt = toCompilePrompt('no-todo', RULE);
		expect(prompt).toContain(
			'a map with at least one of `glob`, `grep`, `count`, `decide`, or a nonempty list of selectors, each with an `id` (kebab-case, unique among the selectors) and at least one of those four;'
		);
		expect(prompt).not.toContain('those three');
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const replaced = yaml.replace(
			"select:\n  glob: 'src/routes/**/*.ts'\n",
			'select:\n  - id: long\n    count:\n      lines: { min: 300 }\n'
		);
		expect(parseTest(replaced).select).toEqual([{ id: 'long', count: { lines: { min: 300 } } }]);
	});

	test('the count example in the compile prompt holds valid assertions of the example test.yaml, judged by file and by line', () => {
		const yaml = EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const assertions = COUNT_EXAMPLE.split('```yaml\n')[1]!.split('```')[0]!;
		const counted = parseTest(`${yaml}${assertions}`).assert.slice(-2);
		expect(counted.map(({ id, each, count, grep }) => ({ id, each, count, grep }))).toEqual([
			{
				id: 'few-todos',
				each: 'file',
				count: { mentions: { word: 'TODO', max: 3 } },
				grep: undefined
			},
			{ id: 'line-width', each: 'line', count: { chars: { max: 120 } }, grep: undefined }
		]);
	});

	test('the counting rules read word for word the same in the compile prompt, the README and core/AGENTS.md', () => {
		/** The text with every run of whitespace as one space, so line wrapping does not count. */
		const flat = (text: string): string => text.replace(/\s+/g, ' ');
		const readme = flat(readFileSync(new URL('../../../README.md', import.meta.url), 'utf8'));
		const guide = flat(readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8'));
		const prompt = flat(toCompilePrompt('no-todo', RULE));
		expect(COUNT_RULES).toHaveLength(9);
		for (const rule of COUNT_RULES) {
			expect(prompt).toContain(flat(rule));
			expect(readme).toContain(flat(rule));
			expect(guide).toContain(flat(rule));
		}
	});

	test('no doc promises a count by Intl.Segmenter, graphemes, or ASCII word boundaries any more', () => {
		const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
		const guide = readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8');
		const prompt = toCompilePrompt('no-todo', RULE);
		for (const text of [readme, guide, prompt]) {
			expect(text).not.toContain('Intl.Segmenter');
			expect(text).not.toContain('grapheme');
			expect(text).not.toContain('no ASCII letter');
			expect(text).not.toContain('one alternation');
		}
	});

	const prompts: [string, string][] = [
		['toCompilePrompt', toCompilePrompt('no-todo', RULE)],
		['toRulePrompt', toRulePrompt('no-todo')],
		['NEW_TEST_PROMPT', NEW_TEST_PROMPT]
	];

	test.each(prompts)('%s says npx, never bunx or bun run', (_, prompt) => {
		expect(prompt).toContain('npx agentests');
		expect(prompt).not.toContain('bunx');
		expect(prompt).not.toContain('bun run');
	});
});
