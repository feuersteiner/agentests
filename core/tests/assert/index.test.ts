import { describe, expect, test } from 'bun:test';
import { AssertOrchestrator } from '../../src/assert/index.ts';
import { InMemorySource } from '../../src/sources/index.ts';
import { stubEngines } from '../helpers/engines.ts';
import type { EngineCall } from '../helpers/engines.ts';
import type { AgentTestAssertion, AgentTestFinding } from '../../src/assert/types.ts';
import type { AgentTestEngines } from '../../src/engines/types.ts';

const THRESHOLD = 0.7;

/** An assertion with the given fields; without grep, decide alone judges it. */
const toAssertion = (overrides: Partial<AgentTestAssertion> = {}): AgentTestAssertion => ({
	id: 'check',
	description: 'The file passes the check.',
	error: 'Fix the file.',
	...overrides
});

/** An orchestrator over the engines with the test threshold. */
const toOrchestrator = (engines: AgentTestEngines): AssertOrchestrator =>
	new AssertOrchestrator(engines, { threshold: THRESHOLD });

/** Each finding as its source path and assertion id. */
const toPairs = (findings: AgentTestFinding[]): string[][] =>
	findings.map(({ source, assertion }) => [source.path, assertion.id]);

const source = new InMemorySource('src/a.ts', 'const a = 1; // TODO');

describe('AssertOrchestrator.run', () => {
	test('a source failing grep, then decide, gives one finding', async () => {
		const { engines } = stubEngines({ grep: () => 1, decide: () => 0 });
		const findings = await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], [source]);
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
			const findings = await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], [source]);
			expect(findings).toHaveLength(count);
		}
	);

	test.each([
		[0, 1],
		[0.69, 1],
		[THRESHOLD, 0],
		[1, 0]
	])(
		'decide scoring %p gives %p finding(s): it fails strictly below the threshold',
		async (score, count) => {
			const { engines } = stubEngines({ decide: () => score });
			const findings = await toOrchestrator(engines).run([toAssertion()], [source]);
			expect(findings).toHaveLength(count);
		}
	);

	test.each<[string, number, number, EngineCall['engine'][]]>([
		['grep clears', 0, 0, ['grep']],
		['decide clears', 1, 1, ['grep', 'decide']],
		['nothing clears', 1, 0, ['grep', 'decide']]
	])(
		'grep runs before decide, and a source grep clears never reaches decide: %s',
		async (_, grep, decide, called) => {
			const { engines, calls } = stubEngines({ grep: () => grep, decide: () => decide });
			await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], [source]);
			expect(calls.map(({ engine }) => engine)).toEqual(called);
		}
	);

	test('grep receives the content and its pattern, decide the content and the description', async () => {
		const { engines, calls } = stubEngines({ grep: () => 1, decide: () => 0 });
		const assertion = toAssertion({ grep: ['TODO', 'FIXME'] });
		await toOrchestrator(engines).run([assertion], [source]);
		expect(calls).toEqual([
			{ engine: 'grep', input: source.open(), criteria: ['TODO', 'FIXME'] },
			{ engine: 'decide', input: source.open(), criteria: 'The file passes the check.' }
		]);
	});

	test('an assertion without grep calls decide alone, never reason', async () => {
		const { engines, calls } = stubEngines({ decide: () => 0 });
		const findings = await toOrchestrator(engines).run([toAssertion()], [source]);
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
		const findings = await toOrchestrator(engines).run(assertions, sources);
		expect(toPairs(findings)).toEqual([
			['a.ts', 'no-todo'],
			['a.ts', 'no-fixme'],
			['c.ts', 'no-todo'],
			['c.ts', 'no-fixme']
		]);
	});

	test('each finding carries the source and the assertion it failed', async () => {
		const { engines } = stubEngines({ grep: () => 1, decide: () => 0 });
		const assertion = toAssertion({ grep: 'TODO' });
		const [finding] = await toOrchestrator(engines).run([assertion], [source]);
		expect(finding?.source).toBe(source);
		expect(finding?.assertion).toBe(assertion);
	});

	test('an empty source list gives no findings and calls no engine', async () => {
		const { engines, calls } = stubEngines({ grep: () => 1, decide: () => 0 });
		const findings = await toOrchestrator(engines).run([toAssertion({ grep: 'TODO' })], []);
		expect(findings).toEqual([]);
		expect(calls).toEqual([]);
	});
});
