import { describe, expect, test } from 'bun:test';
import { AssertOrchestrator } from '../../src/assert/index.ts';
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

/** An assertion with the given fields; without grep, decide alone judges it. */
const toAssertion = (overrides: Partial<AgentTestAssertion> = {}): AgentTestAssertion => ({
	id: 'check',
	description: 'The file passes the check.',
	error: 'Fix the file.',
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
		expect(findings).toEqual([{ source, assertion, outcome: 'fail' }]);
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
