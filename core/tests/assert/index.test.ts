import { describe, expect, test } from 'bun:test';
import { AssertOrchestrator } from '../../src/assert/index.ts';
import { createCountEngine } from '../../src/engines/count.ts';
import { createGrepEngine } from '../../src/engines/grep.ts';
import { createWordEngine } from '../../src/engines/word.ts';
import { InMemorySource } from '../../src/sources/index.ts';
import { stubEngines } from '../helpers/engines.ts';
import type { EngineCall } from '../helpers/engines.ts';
import type {
	AgentTestAssertion,
	AgentTestFinding,
	AgentTestFindingOutcome,
	AgentTestThresholds
} from '../../src/assert/types.ts';
import type { AgentTestEngines } from '../../src/engines/types.ts';

/** The thresholds a Test gets when its test.yaml sets none. */
const DEFAULTS: AgentTestThresholds = { warn: 0.25, fail: 0.75 };

/** An assertion with the given fields; without grep, decide alone judges it; it judges the whole file unless `each` says otherwise. */
const toAssertion = (overrides: Partial<AgentTestAssertion> = {}): AgentTestAssertion => ({
	id: 'check',
	description: 'The file passes the check.',
	error: 'Fix the file.',
	each: 'file',
	...overrides
});

/** An orchestrator over the engines. */
const toOrchestrator = (engines: AgentTestEngines): AssertOrchestrator =>
	new AssertOrchestrator(engines);

/** Each finding as its source path and assertion id. */
const toPairs = (findings: AgentTestFinding[]): string[][] =>
	findings.map(({ source, assertion }) => [source.path, assertion.id]);

const source = new InMemorySource('src/a.ts', 'const a = 1; // TODO');

describe('AssertOrchestrator.run', () => {
	test('a source failing grep, then decide, gives one finding', async () => {
		const { engines } = stubEngines({ grep: () => 1, decide: () => 0 });
		const findings = await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], DEFAULTS, [
			source
		]);
		expect(toPairs(findings)).toEqual([['src/a.ts', 'check']]);
	});

	test.each([
		[0, 0],
		[1, 1],
		[3, 1]
	])(
		'grep scoring %p gives %p finding(s) when decide fails: it reaches decide on at least one match',
		async (score, count) => {
			const { engines } = stubEngines({ grep: () => score, decide: () => 0 });
			const findings = await toOrchestrator(engines).run(
				[toAssertion({ grep: 'TODO' })],
				DEFAULTS,
				[source]
			);
			expect(findings).toHaveLength(count);
		}
	);

	test.each<[number, AgentTestFindingOutcome | undefined]>([
		[0, 'fail'],
		[0.2, 'fail'],
		[0.25, 'fail'],
		[0.26, 'warn'],
		[0.5, 'warn'],
		[0.74, 'warn'],
		[0.75, 'warn'],
		[0.76, undefined],
		[1, undefined]
	])(
		'decide scoring %p gives %p under the default thresholds: the failure score, one minus it, fails at 0.75 or more and warns at 0.25 or more',
		async (score, outcome) => {
			const { engines } = stubEngines({ decide: () => score });
			const findings = await toOrchestrator(engines).run([toAssertion()], DEFAULTS, [source]);
			expect(findings.map((finding) => finding.outcome)).toEqual(outcome ? [outcome] : []);
		}
	);

	test.each<[number, AgentTestFindingOutcome | undefined]>([
		[0.1, 'fail'],
		[0.11, 'warn'],
		[0.5, 'warn'],
		[0.6, 'warn'],
		[0.61, undefined]
	])(
		'decide scoring %p gives %p under custom thresholds warn 0.4 and fail 0.9',
		async (score, outcome) => {
			const { engines } = stubEngines({ decide: () => score });
			const thresholds = { warn: 0.4, fail: 0.9 };
			const findings = await toOrchestrator(engines).run([toAssertion()], thresholds, [source]);
			expect(findings.map((finding) => finding.outcome)).toEqual(outcome ? [outcome] : []);
		}
	);

	test.each<[number, AgentTestFindingOutcome | undefined]>([
		[0.5, 'fail'],
		[0.51, undefined]
	])(
		'with warn equal to fail, decide scoring %p gives %p: nothing only warns',
		async (score, outcome) => {
			const { engines } = stubEngines({ decide: () => score });
			const thresholds = { warn: 0.5, fail: 0.5 };
			const findings = await toOrchestrator(engines).run([toAssertion()], thresholds, [source]);
			expect(findings.map((finding) => finding.outcome)).toEqual(outcome ? [outcome] : []);
		}
	);

	test.each<[number, number, number, AgentTestFindingOutcome | undefined]>([
		[0.1, 0.2, 0.8, 'fail'],
		[0.1, 0.2, 0.9, 'warn'],
		[0.45, 0.9, 0.55, 'warn'],
		[0.25, 0.66, 0.34, 'fail']
	])(
		'with warn %p and fail %p, decide scoring %p gives %p: a failure score exactly on a threshold reaches it',
		async (warn, fail, score, outcome) => {
			const { engines } = stubEngines({ decide: () => score });
			const findings = await toOrchestrator(engines).run([toAssertion()], { warn, fail }, [source]);
			expect(findings.map((finding) => finding.outcome)).toEqual(outcome ? [outcome] : []);
		}
	);

	test('every two-decimal threshold and decide score give the outcome hundredths arithmetic gives', async () => {
		/** The outcome in whole hundredths: the failure score 100 - score against each threshold. */
		const expected = (warn: number, fail: number, score: number): string =>
			100 - score >= fail ? 'fail' : 100 - score >= warn ? 'warn' : 'clear';
		const hundredths = Array.from({ length: 101 }, (_, index) => index);
		const sources = hundredths.map((score) => new InMemorySource(`${score}.ts`, String(score)));
		const { engines } = stubEngines({ decide: (input) => Number(input) / 100 });
		const orchestrator = toOrchestrator(engines);
		const mismatches: string[] = [];
		// Each threshold value once as `fail` (with `warn` 0) and once as `warn` (with `fail` 1), against every score.
		const cases = hundredths.flatMap((threshold): [number, number][] => [
			[0, threshold],
			[threshold, 100]
		]);
		for (const [warn, fail] of cases) {
			const thresholds = { warn: warn / 100, fail: fail / 100 };
			const findings = await orchestrator.run([toAssertion()], thresholds, sources);
			const outcomes = new Map(findings.map(({ source, outcome }) => [source.path, outcome]));
			for (const score of hundredths) {
				const actual = outcomes.get(`${score}.ts`) ?? 'clear';
				if (actual !== expected(warn, fail, score))
					mismatches.push(`warn ${warn} fail ${fail} score ${score}: ${actual}`);
			}
		}
		expect(mismatches).toEqual([]);
	});

	test('a source grep clears gives no finding, whatever the thresholds', async () => {
		const { engines, calls } = stubEngines({ grep: () => 0, decide: () => 0 });
		const thresholds = { warn: 0, fail: 0 };
		const assertion = toAssertion({ grep: 'TODO' });
		const findings = await toOrchestrator(engines).run([assertion], thresholds, [source]);
		expect(findings).toEqual([]);
		expect(calls.map(({ engine }) => engine)).toEqual(['grep']);
	});

	test('failures and warnings keep the order by source, then assertion', async () => {
		const sources = [new InMemorySource('a.ts', 'a'), new InMemorySource('b.ts', 'b')];
		const assertions = [toAssertion({ id: 'first' }), toAssertion({ id: 'second' })];
		const scores: Record<string, number> = { a: 0.5, b: 0 };
		const { engines } = stubEngines({ decide: (input) => scores[input] ?? 1 });
		const findings = await toOrchestrator(engines).run(assertions, DEFAULTS, sources);
		expect(
			findings.map(({ source, assertion, outcome }) => [source.path, assertion.id, outcome])
		).toEqual([
			['a.ts', 'first', 'warn'],
			['a.ts', 'second', 'warn'],
			['b.ts', 'first', 'fail'],
			['b.ts', 'second', 'fail']
		]);
	});

	test.each<[string, number, number, EngineCall['engine'][]]>([
		['grep clears', 0, 0, ['grep']],
		['decide clears', 1, 1, ['grep', 'decide']],
		['nothing clears', 1, 0, ['grep', 'decide']]
	])(
		'grep runs before decide, and a source grep clears never reaches decide: %s',
		async (_, grep, decide, called) => {
			const { engines, calls } = stubEngines({ grep: () => grep, decide: () => decide });
			await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], DEFAULTS, [source]);
			expect(calls.map(({ engine }) => engine)).toEqual(called);
		}
	);

	test('grep receives the content and its pattern, decide the content and the description', async () => {
		const { engines, calls } = stubEngines({ grep: () => 1, decide: () => 0 });
		const assertion = toAssertion({ grep: ['TODO', 'FIXME'] });
		await toOrchestrator(engines).run([assertion], DEFAULTS, [source]);
		expect(calls).toEqual([
			{ engine: 'grep', input: source.open(), criteria: ['TODO', 'FIXME'] },
			{ engine: 'decide', input: source.open(), criteria: 'The file passes the check.' }
		]);
	});

	test('an assertion with assumes sends decide only the description, and its finding carries the assertion as given', async () => {
		const { engines, calls } = stubEngines({ grep: () => 1, decide: () => 0 });
		const assumes = 'The team tracks work in the issue tracker.';
		const assertion = toAssertion({ grep: 'TODO', assumes });
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, [source]);
		expect(calls).toEqual([
			{ engine: 'grep', input: source.open(), criteria: 'TODO' },
			{ engine: 'decide', input: source.open(), criteria: 'The file passes the check.' }
		]);
		expect(findings).toEqual([{ source, assertion, outcome: 'fail', lines: [] }]);
		expect(findings[0]!.assertion.assumes).toBe(assumes);
	});

	test.each([0, 0.5, 1])(
		'assumes leaves the outcome of a decide score of %p unchanged',
		async (score) => {
			const outcomes = await Promise.all(
				[toAssertion(), toAssertion({ assumes: 'The check still matters.' })].map(
					async (assertion) => {
						const { engines } = stubEngines({ decide: () => score });
						const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, [source]);
						return findings.map((finding) => finding.outcome);
					}
				)
			);
			expect(outcomes[1]).toEqual(outcomes[0]!);
		}
	);

	test('an assertion without grep calls decide alone', async () => {
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const findings = await toOrchestrator(engines).run([toAssertion()], DEFAULTS, [source]);
		expect(calls.map(({ engine }) => engine)).toEqual(['decide']);
		expect(findings).toHaveLength(1);
	});

	test('several assertions on several sources give findings ordered by source, then assertion', async () => {
		const sources = [
			new InMemorySource('a.ts', 'TODO FIXME'),
			new InMemorySource('b.ts', 'clean'),
			new InMemorySource('c.ts', 'FIXME TODO')
		];
		const assertions = [
			toAssertion({ id: 'no-todo', grep: 'TODO' }),
			toAssertion({ id: 'no-fixme', grep: 'FIXME' })
		];
		const { engines } = stubEngines({
			decide: () => 0,
			grep: async (input, criteria) => {
				// Later sources finish first, so the order cannot come from completion.
				await Bun.sleep(input === 'TODO FIXME' ? 10 : 0);
				return input.includes(String(criteria)) ? 1 : 0;
			}
		});
		const findings = await toOrchestrator(engines).run(assertions, DEFAULTS, sources);
		expect(toPairs(findings)).toEqual([
			['a.ts', 'no-todo'],
			['a.ts', 'no-fixme'],
			['c.ts', 'no-todo'],
			['c.ts', 'no-fixme']
		]);
	});

	test('each finding carries the source, the assertion it failed, and its outcome', async () => {
		const { engines } = stubEngines({ grep: () => 1, decide: () => 0 });
		const assertion = toAssertion({ grep: 'TODO' });
		const [finding] = await toOrchestrator(engines).run([assertion], DEFAULTS, [source]);
		expect(finding?.source).toBe(source);
		expect(finding?.assertion).toBe(assertion);
		expect(finding?.outcome).toBe('fail');
	});

	test('an empty source list gives no findings and calls no engine', async () => {
		const { engines, calls } = stubEngines({ grep: () => 1, decide: () => 0 });
		const findings = await toOrchestrator(engines).run(
			[toAssertion({ grep: 'TODO' })],
			DEFAULTS,
			[]
		);
		expect(findings).toEqual([]);
		expect(calls).toEqual([]);
	});
});

/** A grep stub that counts real matches of its one pattern, as the grep engine does. */
const countMatches = (input: string, criteria: unknown): number =>
	Array.from(input.matchAll(new RegExp(String(criteria), 'g'))).length;

/** The inputs one engine received, in order. */
const inputsOf = (calls: EngineCall[], engine: EngineCall['engine']): string[] =>
	calls.filter((call) => call.engine === engine).map(({ input }) => input);

/** Five lines, two holding TODO, one blank and one whitespace-only, with CRLF and no final ending. */
const MIXED = 'const a = 1; // TODO\r\n\r\n   \r\nconst b = 2;\nlet c; // TODO later';

describe('AssertOrchestrator.run with each', () => {
	test('each: file sends grep and decide the whole content once, exactly as before', async () => {
		const mixed = new InMemorySource('src/m.ts', MIXED);
		const { engines, calls } = stubEngines({ grep: countMatches, decide: () => 0 });
		const findings = await toOrchestrator(engines).run(
			[toAssertion({ grep: 'TODO', each: 'file' })],
			DEFAULTS,
			[mixed]
		);
		expect(calls).toEqual([
			{ engine: 'grep', input: MIXED, criteria: 'TODO' },
			{ engine: 'decide', input: MIXED, criteria: 'The file passes the check.' }
		]);
		expect(findings).toEqual([
			{ source: mixed, assertion: findings[0]!.assertion, outcome: 'fail', lines: [] }
		]);
	});

	test('each: line with a grep greps every counted line and sends only the matching lines to decide, one call each', async () => {
		const { engines, calls } = stubEngines({ grep: countMatches, decide: () => 1 });
		await toOrchestrator(engines).run([toAssertion({ grep: 'TODO', each: 'line' })], DEFAULTS, [
			new InMemorySource('src/m.ts', MIXED)
		]);
		expect(inputsOf(calls, 'grep')).toEqual([
			'const a = 1; // TODO',
			'const b = 2;',
			'let c; // TODO later'
		]);
		expect(inputsOf(calls, 'decide')).toEqual(['const a = 1; // TODO', 'let c; // TODO later']);
	});

	test('each: line without a grep sends every counted line to decide, one call each, without its line ending', async () => {
		const { engines, calls } = stubEngines({ decide: () => 1 });
		await toOrchestrator(engines).run([toAssertion({ each: 'line' })], DEFAULTS, [
			new InMemorySource('src/m.ts', MIXED)
		]);
		expect(calls.map(({ engine }) => engine)).toEqual(['decide', 'decide', 'decide']);
		expect(inputsOf(calls, 'decide')).toEqual([
			'const a = 1; // TODO',
			'const b = 2;',
			'let c; // TODO later'
		]);
	});

	test.each<[string, 'line' | 'file', string | undefined, number, number]>([
		['each: file and no grep', 'file', undefined, 0, 1],
		['each: file and a grep matching two lines', 'file', 'TODO', 1, 1],
		['each: file and a grep matching none', 'file', 'FIXME', 1, 0],
		['each: line and no grep', 'line', undefined, 0, 3],
		['each: line and a grep matching two lines', 'line', 'TODO', 3, 2],
		['each: line and a grep matching none', 'line', 'FIXME', 3, 0]
	])(
		'the grep and model calls for one file of three counted lines with %s',
		async (_name, each, grep, greps, decides) => {
			const { engines, calls } = stubEngines({ grep: countMatches, decide: () => 1 });
			await toOrchestrator(engines).run([toAssertion({ grep, each })], DEFAULTS, [
				new InMemorySource('src/m.ts', MIXED)
			]);
			expect(inputsOf(calls, 'grep')).toHaveLength(greps);
			expect(inputsOf(calls, 'decide')).toHaveLength(decides);
		}
	);

	test.each<[string, string]>([
		['an empty source', ''],
		['blank and whitespace-only lines', '\n  \n\t\r\n  \n']
	])(
		'each: line on %s calls no engine and clears, while each: file still judges it',
		async (_name, content) => {
			const empty = new InMemorySource('src/empty.ts', content);
			const line = stubEngines({ grep: countMatches, decide: () => 0 });
			const lineFindings = await toOrchestrator(line.engines).run(
				[toAssertion({ each: 'line' })],
				DEFAULTS,
				[empty]
			);
			expect(line.calls).toEqual([]);
			expect(lineFindings).toEqual([]);
			const file = stubEngines({ decide: () => 0 });
			const fileFindings = await toOrchestrator(file.engines).run(
				[toAssertion({ each: 'file' })],
				DEFAULTS,
				[empty]
			);
			expect(inputsOf(file.calls, 'decide')).toEqual([content]);
			expect(fileFindings).toHaveLength(1);
		}
	);

	test('each: line keeps a line whole, leading and trailing whitespace included', async () => {
		const long = `  ${'x'.repeat(50_000)}  `;
		const { engines, calls } = stubEngines({ decide: () => 1 });
		await toOrchestrator(engines).run([toAssertion({ each: 'line' })], DEFAULTS, [
			new InMemorySource('src/long.ts', `${long}\n`)
		]);
		expect(inputsOf(calls, 'decide')).toEqual([long]);
	});

	test('with each: line, ^ and $ in a grep match at each line, and a grep spanning lines matches none', async () => {
		const content = 'intro\nTODO first\nmiddle TODO\n';
		const run = async (grep: string, each: 'line' | 'file'): Promise<string[]> => {
			const { engines, calls } = stubEngines({ grep: countMatches, decide: () => 1 });
			await toOrchestrator(engines).run([toAssertion({ grep, each })], DEFAULTS, [
				new InMemorySource('src/a.ts', content)
			]);
			return inputsOf(calls, 'decide');
		};
		expect(await run('^TODO', 'line')).toEqual(['TODO first']);
		expect(await run('^TODO', 'file')).toEqual([]);
		expect(await run('TODO$', 'line')).toEqual(['middle TODO']);
		expect(await run('intro\\nTODO', 'line')).toEqual([]);
		expect(await run('intro\\nTODO', 'file')).toEqual([content]);
	});

	test.each<[string, number[], AgentTestFindingOutcome | undefined]>([
		['every line clears', [1, 1, 1], undefined],
		['one line warns', [1, 0.5, 1], 'warn'],
		['one line fails', [1, 1, 0], 'fail'],
		['one line warns and one fails', [0.5, 1, 0], 'fail'],
		['every line warns', [0.5, 0.5, 0.5], 'warn']
	])(
		'each: line gives one finding for the source with the worst line outcome: %s',
		async (_name, scores, outcome) => {
			const lines = ['first', 'second', 'third'];
			const { engines } = stubEngines({ decide: (input) => scores[lines.indexOf(input)]! });
			const multi = new InMemorySource('src/m.ts', lines.join('\n'));
			const findings = await toOrchestrator(engines).run(
				[toAssertion({ each: 'line' })],
				DEFAULTS,
				[multi]
			);
			expect(findings.map((finding) => [finding.source.path, finding.outcome])).toEqual(
				outcome ? [['src/m.ts', outcome]] : []
			);
		}
	);

	test('each: line applies the Test thresholds to each line before the worst outcome is taken', async () => {
		const scores: Record<string, number> = { first: 0.95, second: 0.7 };
		const run = async (warn: number, fail: number) => {
			const { engines } = stubEngines({ decide: (input) => scores[input]! });
			const findings = await toOrchestrator(engines).run(
				[toAssertion({ each: 'line' })],
				{ warn, fail },
				[new InMemorySource('src/m.ts', 'first\nsecond\n')]
			);
			return findings.map(({ outcome }) => outcome);
		};
		expect(await run(0.25, 0.75)).toEqual(['warn']);
		expect(await run(0.25, 0.3)).toEqual(['fail']);
		expect(await run(0.4, 0.75)).toEqual([]);
		expect(await run(0.05, 0.75)).toEqual(['warn']);
	});

	test('each: line judges the lines of one source concurrently', async () => {
		let inFlight = 0;
		let most = 0;
		const { engines } = stubEngines({
			decide: async () => {
				inFlight += 1;
				most = Math.max(most, inFlight);
				await Bun.sleep(5);
				inFlight -= 1;
				return 1;
			}
		});
		await toOrchestrator(engines).run([toAssertion({ each: 'line' })], DEFAULTS, [
			new InMemorySource('src/m.ts', 'a\nb\nc\nd\n')
		]);
		expect(most).toBe(4);
	});

	test('assertions on line and on file in one Test each judge their own inputs, ordered by source, then assertion', async () => {
		const sources = [
			new InMemorySource('a.ts', 'ok\nTODO here\n'),
			new InMemorySource('b.ts', 'ok\nok\n')
		];
		const assertions = [
			toAssertion({ id: 'by-line', each: 'line' }),
			toAssertion({ id: 'by-file', each: 'file' })
		];
		const { engines, calls } = stubEngines({
			decide: (input) => (input.includes('TODO') ? 0 : 1)
		});
		const findings = await toOrchestrator(engines).run(assertions, DEFAULTS, sources);
		expect(toPairs(findings)).toEqual([
			['a.ts', 'by-line'],
			['a.ts', 'by-file']
		]);
		expect(inputsOf(calls, 'decide').sort()).toEqual(
			['ok', 'TODO here', 'ok\nTODO here\n', 'ok', 'ok', 'ok\nok\n'].sort()
		);
	});
});

describe('AssertOrchestrator.run with count', () => {
	/** Stub engines with the real count, grep, and word engines; decide is never stubbed, so a model call rejects. */
	const offline = () =>
		stubEngines({ count: createCountEngine(), grep: createGrepEngine(), word: createWordEngine() });

	/** The outcome of each source on one assertion, as `path outcome`. */
	const toOutcomes = (findings: AgentTestFinding[]): string[] =>
		findings.map(({ source, outcome }) => `${source.path} ${outcome}`);

	test('a count judges alone, with no model call: a source breaking a bound fails, one keeping it clears', async () => {
		const { engines, calls } = offline();
		const assertion = toAssertion({ count: { lines: { max: 2 } } });
		const sources = [
			new InMemorySource('short.md', 'one\ntwo\n'),
			new InMemorySource('long.md', 'one\ntwo\nthree\n')
		];
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, sources);
		expect(toOutcomes(findings)).toEqual(['long.md fail']);
		expect(calls.map(({ engine }) => engine)).toEqual(['count', 'count']);
	});

	test('a count never sends the description anywhere', async () => {
		const { engines, calls } = offline();
		const assertion = toAssertion({ count: { mentions: { word: 'TODO', max: 0 } } });
		await toOrchestrator(engines).run([assertion], DEFAULTS, [source]);
		expect(calls.some(({ criteria }) => criteria === assertion.description)).toBe(false);
		expect(calls.map(({ engine }) => engine)).toEqual(['word']);
	});

	test.each<[string, AgentTestThresholds]>([
		['warn 0 and fail 0', { warn: 0, fail: 0 }],
		['warn 1 and fail 1', { warn: 1, fail: 1 }],
		['the defaults', DEFAULTS]
	])(
		'a count fails a broken bound and clears a kept one whatever the thresholds: %s',
		async (_, thresholds) => {
			const { engines } = offline();
			const assertion = toAssertion({ count: { words: { max: 2 } } });
			const sources = [
				new InMemorySource('ok.md', 'one two'),
				new InMemorySource('no.md', 'a b c')
			];
			const findings = await toOrchestrator(engines).run([assertion], thresholds, sources);
			expect(toOutcomes(findings)).toEqual(['no.md fail']);
		}
	);

	test('each: line counts each line holding a non-whitespace character on its own, and one line breaking a bound fails the source once', async () => {
		const { engines, calls } = offline();
		const assertion = toAssertion({ each: 'line', count: { chars: { max: 5 } } });
		const sources = [
			new InMemorySource('ok.md', 'short\n\n   \nfine\n'),
			new InMemorySource('no.md', 'short\ntoo long\nlonger still\n')
		];
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, sources);
		expect(toOutcomes(findings)).toEqual(['no.md fail']);
		expect(inputsOf(calls, 'count').sort()).toEqual(
			['short', 'fine', 'short', 'too long', 'longer still'].sort()
		);
	});

	test('mentions per line and per file differ: two lines with one TODO each keep max 1 by line and break it by file', async () => {
		const twoTodos = new InMemorySource('a.ts', '// TODO one\n// TODO two\n');
		const count = { mentions: { word: 'TODO', max: 1 } };
		const byLine = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'line', count })],
			DEFAULTS,
			[twoTodos]
		);
		const byFile = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'file', count })],
			DEFAULTS,
			[twoTodos]
		);
		expect(toOutcomes(byLine)).toEqual([]);
		expect(toOutcomes(byFile)).toEqual(['a.ts fail']);
	});

	test('a pattern spanning two lines matches with each: file and never with each: line', async () => {
		const spanning = new InMemorySource('a.md', 'end\nstart\n');
		const count = { mentions: { pattern: 'end\\nstart', max: 0 } };
		const byLine = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'line', count })],
			DEFAULTS,
			[spanning]
		);
		const byFile = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'file', count })],
			DEFAULTS,
			[spanning]
		);
		expect(toOutcomes(byLine)).toEqual([]);
		expect(toOutcomes(byFile)).toEqual(['a.md fail']);
	});

	test('an empty source is one empty input with each: file, so a min fails it, and no input with each: line, so it clears', async () => {
		const empty = new InMemorySource('empty.md', '');
		const count = { words: { min: 1 } };
		const byFile = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'file', count })],
			DEFAULTS,
			[empty]
		);
		const byLine = await toOrchestrator(offline().engines).run(
			[toAssertion({ each: 'line', count })],
			DEFAULTS,
			[empty]
		);
		expect(toOutcomes(byFile)).toEqual(['empty.md fail']);
		expect(toOutcomes(byLine)).toEqual([]);
	});

	test('min: 1 with each: file fails a source missing the word and clears one holding it', async () => {
		const { engines } = offline();
		const assertion = toAssertion({ count: { mentions: { word: 'license', min: 1 } } });
		const sources = [
			new InMemorySource('with.ts', '// MIT License\ncode\n'),
			new InMemorySource('without.ts', 'code\n')
		];
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, sources);
		expect(toOutcomes(findings)).toEqual(['without.ts fail']);
	});

	test('beside a count assertion, an assertion without a count makes exactly the engine calls it makes alone', async () => {
		const plain = toAssertion({ id: 'plain', grep: 'TODO' });
		const counted = toAssertion({ id: 'counted', count: { lines: { max: 0 } } });
		const alone = stubEngines({ grep: () => 1, decide: () => 0.5 });
		await toOrchestrator(alone.engines).run([plain], DEFAULTS, [source]);
		const together = stubEngines({ grep: () => 1, count: createCountEngine(), decide: () => 0.5 });
		const findings = await toOrchestrator(together.engines).run([plain, counted], DEFAULTS, [
			source
		]);
		expect(together.calls.filter(({ engine }) => engine !== 'count')).toEqual(alone.calls);
		expect(together.calls.filter(({ engine }) => engine === 'count')).toEqual([
			{ engine: 'count', input: source.open(), criteria: 'lines' }
		]);
		expect(findings.map(({ assertion, outcome }) => [assertion.id, outcome])).toEqual([
			['plain', 'warn'],
			['counted', 'fail']
		]);
	});
});

describe('AssertOrchestrator.run lines and detail', () => {
	/** Stub engines with the real count and grep engines; decide is never stubbed, so a model call rejects. */
	const offline = () =>
		stubEngines({ count: createCountEngine(), grep: createGrepEngine(), word: createWordEngine() });

	/** Each line of each finding as `path:line outcome quote`, then ` (detail)` when it has one. */
	const toLineSummaries = (findings: AgentTestFinding[]): string[] =>
		findings.flatMap(({ source, lines }) =>
			lines.map(
				({ line, outcome, quote, detail }) =>
					`${source.path}:${line} ${outcome} ${quote}${detail === undefined ? '' : ` (${detail})`}`
			)
		);

	test('each: line without a grep names every line that fails or warns, numbered among all lines, blank ones and CRLF included, with its own outcome and its text as the quote', async () => {
		const scores: Record<string, number> = {
			'const a = 1; // TODO': 0,
			'let c; // TODO later': 0.5
		};
		const { engines } = stubEngines({ decide: (input) => scores[input] ?? 1 });
		const findings = await toOrchestrator(engines).run([toAssertion({ each: 'line' })], DEFAULTS, [
			new InMemorySource('src/m.ts', MIXED)
		]);
		expect(findings.map(({ outcome }) => outcome)).toEqual(['fail']);
		expect(toLineSummaries(findings)).toEqual([
			'src/m.ts:1 fail const a = 1; // TODO',
			'src/m.ts:5 warn let c; // TODO later'
		]);
		expect(findings[0]!.detail).toBeUndefined();
	});

	test('each: line with a grep names only the lines that reach decide and fail or warn, a lone CR ending a line, leading and trailing whitespace kept in the quote', async () => {
		const text = '  // TODO first  \rclean line\n\n// TODO second\n// TODO cleared\n';
		const scores: Record<string, number> = { '// TODO second': 0, '// TODO cleared': 1 };
		const { engines, calls } = stubEngines({
			grep: countMatches,
			decide: (input) => scores[input] ?? 0
		});
		const findings = await toOrchestrator(engines).run(
			[toAssertion({ each: 'line', grep: 'TODO' })],
			DEFAULTS,
			[new InMemorySource('src/t.ts', text)]
		);
		expect(toLineSummaries(findings)).toEqual([
			'src/t.ts:1 fail   // TODO first  ',
			'src/t.ts:4 fail // TODO second'
		]);
		expect(inputsOf(calls, 'decide')).toEqual([
			'  // TODO first  ',
			'// TODO second',
			'// TODO cleared'
		]);
	});

	test('a finding whose lines all only warn warns, and its lines all warn', async () => {
		const { engines } = stubEngines({ decide: () => 0.5 });
		const findings = await toOrchestrator(engines).run([toAssertion({ each: 'line' })], DEFAULTS, [
			new InMemorySource('src/w.ts', 'one\ntwo\n')
		]);
		expect(findings.map(({ outcome }) => outcome)).toEqual(['warn']);
		expect(toLineSummaries(findings)).toEqual(['src/w.ts:1 warn one', 'src/w.ts:2 warn two']);
	});

	test.each<[string, string | undefined]>([
		['with a grep', 'TODO'],
		['without a grep', undefined]
	])('each: file %s gives a finding with no lines and no detail', async (_name, grep) => {
		const { engines } = stubEngines({ grep: countMatches, decide: () => 0 });
		const findings = await toOrchestrator(engines).run(
			[toAssertion({ each: 'file', ...(grep === undefined ? {} : { grep }) })],
			DEFAULTS,
			[new InMemorySource('src/m.ts', MIXED)]
		);
		expect(findings).toHaveLength(1);
		expect(findings[0]!.lines).toEqual([]);
		expect(findings[0]!.detail).toBeUndefined();
	});

	test('a count with each: file gives the finding each bound it breaks with what it counted, joined by a semicolon, and no lines', async () => {
		const { engines } = offline();
		const assertion = toAssertion({
			count: {
				lines: { min: 1, max: 2 },
				words: { exactly: 5 },
				mentions: { word: 'TODO', max: 0 }
			}
		});
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, [
			new InMemorySource('long.md', 'one\ntwo\nthree TODO\n'),
			new InMemorySource('fine.md', 'one two\nthree four five\n')
		]);
		expect(findings.map(({ source, lines, detail }) => [source.path, lines, detail])).toEqual([
			['long.md', [], '3 lines, max 2; 4 words, exactly 5; 1 mention, max 0']
		]);
	});

	test('a count with each: line names each line breaking a bound with what it counted, and a kept line not at all', async () => {
		const { engines } = offline();
		const assertion = toAssertion({ each: 'line', count: { chars: { max: 5 } } });
		const findings = await toOrchestrator(engines).run([assertion], DEFAULTS, [
			new InMemorySource('no.md', 'short\r\ntoo long\r\n\r\nx\r\nlonger still\r\n')
		]);
		expect(findings[0]!.detail).toBeUndefined();
		expect(toLineSummaries(findings)).toEqual([
			'no.md:2 fail too long (8 chars, max 5)',
			'no.md:5 fail longer still (12 chars, max 5)'
		]);
	});

	test('the lines and details add no engine call: each mode makes the calls its outcome alone needs', async () => {
		const text = '// TODO a\nok\n// TODO b\n';
		const { engines, calls } = stubEngines({ grep: countMatches, decide: () => 0 });
		await toOrchestrator(engines).run(
			[
				toAssertion({ id: 'by-line', each: 'line', grep: 'TODO' }),
				toAssertion({ id: 'by-file', each: 'file', grep: 'TODO' })
			],
			DEFAULTS,
			[new InMemorySource('a.ts', text)]
		);
		expect(calls.filter(({ engine }) => engine === 'decide')).toEqual([
			{ engine: 'decide', input: '// TODO a', criteria: 'The file passes the check.' },
			{ engine: 'decide', input: '// TODO b', criteria: 'The file passes the check.' },
			{ engine: 'decide', input: text, criteria: 'The file passes the check.' }
		]);
		expect(calls.filter(({ engine }) => engine === 'grep')).toHaveLength(4);
	});
});
