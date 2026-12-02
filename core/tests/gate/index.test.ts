import { describe, expect, test } from 'bun:test';
import { GateOrchestrator } from '../../src/gate/index.ts';
import { InMemorySource } from '../../src/sources/index.ts';
import type { AgentTestFinding, AgentTestFindingOutcome } from '../../src/assert/types.ts';
import type { AgentTestGate } from '../../src/gate/types.ts';
import type { Source } from '../../src/sources/index.ts';

/** One source's outcome on each assertion it does not clear, by assertion id. */
type Outcomes = Record<string, AgentTestFindingOutcome>;

/** The findings of one source with the given outcomes, in the order given. */
const toFindings = (source: Source, outcomes: Outcomes): AgentTestFinding[] =>
	Object.entries(outcomes).map(([id, outcome]) => ({
		source,
		assertion: { id, description: `The text passes ${id}.`, error: `Fix ${id}.`, each: 'file' },
		outcome,
		lines: []
	}));

const first = new InMemorySource('emails/a.md', 'a');
const second = new InMemorySource('emails/b.md', 'b');

/** Whether the gate fails a Test whose one source has the outcomes. */
const failsOn = (gate: AgentTestGate | undefined, outcomes: Outcomes): boolean =>
	new GateOrchestrator().run(gate, toFindings(first, outcomes)).failed;

/** Each finding as its source path, assertion id, and outcome. */
const toTriples = (findings: AgentTestFinding[]): string[][] =>
	findings.map(({ source, assertion, outcome }) => [source.path, assertion.id, outcome]);

/** The gate from the issue that specifies it: two warnings, two failures, or three failures and two warnings. */
const NO_SPAM: AgentTestGate = [
	{ warn: ['subject-baits', 'sender-looks-forged'] },
	{ fail: ['sender-looks-forged', 'asks-for-money'] },
	{ count: { fail: 3, warn: 2 } }
];

/** The nested gate from the issue: `subject-baits` fails, and one of the two others warns. */
const NESTED: AgentTestGate = [
	{
		fail: 'subject-baits',
		or: [{ warn: 'sender-looks-forged' }, { warn: 'asks-for-money' }]
	}
];

describe('GateOrchestrator.run', () => {
	test.each<[string, Outcomes, boolean]>([
		['no finding', {}, false],
		['a warning alone', { a: 'warn' }, false],
		['warnings alone', { a: 'warn', b: 'warn' }, false],
		['one failure', { a: 'fail' }, true],
		['a failure beside a warning', { a: 'warn', b: 'fail' }, true]
	])('without a gate, one failing assertion fails the Test: %s', (_, outcomes, failed) => {
		expect(failsOn(undefined, outcomes)).toBe(failed);
	});

	test.each<[string, AgentTestGate, Outcomes, boolean]>([
		['fail: the id fails', [{ fail: 'a' }], { a: 'fail' }, true],
		['fail: the id only warns', [{ fail: 'a' }], { a: 'warn' }, false],
		['fail: the id clears', [{ fail: 'a' }], { b: 'fail' }, false],
		['warn: the id warns', [{ warn: 'a' }], { a: 'warn' }, true],
		['warn: the id fails, which is past a warning', [{ warn: 'a' }], { a: 'fail' }, true],
		['warn: the id clears', [{ warn: 'a' }], { b: 'warn' }, false],
		['fail list: all fail', [{ fail: ['a', 'b'] }], { a: 'fail', b: 'fail' }, true],
		['fail list: one only warns', [{ fail: ['a', 'b'] }], { a: 'fail', b: 'warn' }, false],
		['fail list: one clears', [{ fail: ['a', 'b'] }], { a: 'fail' }, false],
		['warn list: all warn or fail', [{ warn: ['a', 'b'] }], { a: 'warn', b: 'fail' }, true],
		['warn list: one clears', [{ warn: ['a', 'b'] }], { a: 'warn' }, false],
		['count fail: reached', [{ count: { fail: 2 } }], { a: 'fail', b: 'fail', c: 'warn' }, true],
		[
			'count fail: warnings do not count',
			[{ count: { fail: 2 } }],
			{ a: 'fail', b: 'warn' },
			false
		],
		['count warn: warnings count', [{ count: { warn: 2 } }], { a: 'warn', b: 'warn' }, true],
		['count warn: failures count', [{ count: { warn: 2 } }], { a: 'warn', b: 'fail' }, true],
		['count warn: one short', [{ count: { warn: 2 } }], { a: 'warn' }, false],
		['count both: each reached', [{ count: { fail: 1, warn: 2 } }], { a: 'fail', b: 'warn' }, true],
		['count both: fail short', [{ count: { fail: 2, warn: 2 } }], { a: 'fail', b: 'warn' }, false],
		['count both: warn short', [{ count: { fail: 1, warn: 3 } }], { a: 'fail', b: 'warn' }, false],
		[
			'keys in one item: all hold',
			[{ fail: 'a', warn: 'b', count: { warn: 2 } }],
			{ a: 'fail', b: 'warn' },
			true
		],
		[
			'keys in one item: one does not',
			[{ fail: 'a', warn: 'b', count: { warn: 3 } }],
			{ a: 'fail', b: 'warn' },
			false
		],
		['several items: the second holds', [{ fail: 'a' }, { warn: 'b' }], { b: 'warn' }, true],
		['several items: none holds', [{ fail: 'a' }, { fail: 'b' }], { a: 'warn', b: 'warn' }, false],
		[
			'and: every condition holds',
			[{ and: [{ fail: 'a' }, { warn: 'b' }] }],
			{ a: 'fail', b: 'warn' },
			true
		],
		[
			'and: one does not',
			[{ and: [{ fail: 'a' }, { fail: 'b' }] }],
			{ a: 'fail', b: 'warn' },
			false
		],
		['or: one condition holds', [{ or: [{ fail: 'a' }, { fail: 'b' }] }], { b: 'fail' }, true],
		['or: none holds', [{ or: [{ fail: 'a' }, { fail: 'b' }] }], { a: 'warn' }, false],
		[
			'deep nesting: or inside and inside or',
			[{ or: [{ fail: 'c' }, { and: [{ warn: 'a' }, { or: [{ fail: 'b' }, { warn: 'd' }] }] }] }],
			{ a: 'warn', d: 'warn' },
			true
		],
		[
			'deep nesting: the innermost or fails',
			[{ or: [{ fail: 'c' }, { and: [{ warn: 'a' }, { or: [{ fail: 'b' }, { warn: 'd' }] }] }] }],
			{ a: 'warn', b: 'warn' },
			false
		],
		[
			'without a failure, a gate made of warnings fails the Test',
			[{ warn: ['a', 'b'] }],
			{ a: 'warn', b: 'warn' },
			true
		],
		[
			'a gate not met passes the Test beside a failure',
			[{ fail: ['a', 'b'] }],
			{ a: 'fail' },
			false
		]
	])('%s', (_, gate, outcomes, failed) => {
		expect(failsOn(gate, outcomes)).toBe(failed);
	});

	test.each<[string, Outcomes, boolean]>([
		['two warnings', { 'subject-baits': 'warn', 'sender-looks-forged': 'warn' }, true],
		['a failure and a warning', { 'subject-baits': 'warn', 'sender-looks-forged': 'fail' }, true],
		['two failures', { 'sender-looks-forged': 'fail', 'asks-for-money': 'fail' }, true],
		[
			'three failures and two more warnings',
			{ a: 'fail', b: 'fail', c: 'fail', d: 'warn', e: 'warn' },
			true
		],
		[
			'three failures alone, which also count as warnings',
			{ a: 'fail', b: 'fail', c: 'fail' },
			true
		],
		['two failures elsewhere', { a: 'fail', b: 'fail', 'subject-baits': 'warn' }, false],
		['one of each item', { 'subject-baits': 'warn', 'asks-for-money': 'fail' }, false],
		['nothing', {}, false]
	])('the issue gate on no-spam: %s', (_, outcomes, failed) => {
		expect(failsOn(NO_SPAM, outcomes)).toBe(failed);
	});

	test.each<[string, Outcomes, boolean]>([
		[
			'subject-baits fails, sender-looks-forged warns',
			{ 'subject-baits': 'fail', 'sender-looks-forged': 'warn' },
			true
		],
		[
			'subject-baits fails, asks-for-money fails',
			{ 'subject-baits': 'fail', 'asks-for-money': 'fail' },
			true
		],
		['subject-baits fails alone', { 'subject-baits': 'fail' }, false],
		['subject-baits only warns', { 'subject-baits': 'warn', 'asks-for-money': 'warn' }, false],
		[
			'the others warn without subject-baits',
			{ 'sender-looks-forged': 'warn', 'asks-for-money': 'warn' },
			false
		]
	])('the nested issue gate: %s', (_, outcomes, failed) => {
		expect(failsOn(NESTED, outcomes)).toBe(failed);
	});

	test('each source is judged on its own outcomes: the Test fails when one source meets the gate', () => {
		const gate: AgentTestGate = [{ fail: ['a', 'b'] }];
		const split = [...toFindings(first, { a: 'fail' }), ...toFindings(second, { b: 'fail' })];
		expect(new GateOrchestrator().run(gate, split).failed).toBe(false);
		const met = [
			...toFindings(first, { a: 'fail' }),
			...toFindings(second, { a: 'fail', b: 'fail' })
		];
		expect(new GateOrchestrator().run(gate, met).failed).toBe(true);
	});

	test('without a gate, every finding keeps the outcome its thresholds gave', () => {
		const findings = [
			...toFindings(first, { a: 'fail', b: 'warn' }),
			...toFindings(second, { b: 'warn' })
		];
		const result = new GateOrchestrator().run(undefined, findings);
		expect(result.failed).toBe(true);
		expect(result.findings).toEqual(findings);
	});

	test('a failure on a source the gate passes becomes a warning, so no finding fails a passing Test', () => {
		const findings = toFindings(first, { a: 'fail', b: 'warn' });
		const result = new GateOrchestrator().run([{ fail: ['a', 'b'] }], findings);
		expect(result.failed).toBe(false);
		expect(toTriples(result.findings)).toEqual([
			['emails/a.md', 'a', 'warn'],
			['emails/a.md', 'b', 'warn']
		]);
	});

	test('the warnings of a source the gate fails on warnings alone become failures', () => {
		const findings = toFindings(first, { a: 'warn', b: 'warn' });
		const result = new GateOrchestrator().run([{ warn: ['a', 'b'] }], findings);
		expect(result.failed).toBe(true);
		expect(toTriples(result.findings)).toEqual([
			['emails/a.md', 'a', 'fail'],
			['emails/a.md', 'b', 'fail']
		]);
	});

	test('a source the gate fails with a failure keeps each outcome its thresholds gave', () => {
		const findings = toFindings(first, { a: 'fail', b: 'warn' });
		const result = new GateOrchestrator().run([{ fail: 'a', warn: 'b' }], findings);
		expect(result.failed).toBe(true);
		expect(result.findings).toEqual(findings);
	});

	test('findings keep their order, by source then assertion, each source settled on its own', () => {
		const findings = [
			...toFindings(first, { a: 'fail' }),
			...toFindings(second, { a: 'fail', b: 'fail' })
		];
		const result = new GateOrchestrator().run([{ fail: ['a', 'b'] }], findings);
		expect(result.failed).toBe(true);
		expect(toTriples(result.findings)).toEqual([
			['emails/a.md', 'a', 'warn'],
			['emails/b.md', 'a', 'fail'],
			['emails/b.md', 'b', 'fail']
		]);
	});

	test('no findings never fail the Test, with or without a gate', () => {
		expect(new GateOrchestrator().run(undefined, [])).toEqual({ failed: false, findings: [] });
		expect(new GateOrchestrator().run(NO_SPAM, [])).toEqual({ failed: false, findings: [] });
	});
});

describe('GateOrchestrator.run with the lines of a finding', () => {
	/** The findings of one source with the given outcomes, each naming lines with the given outcomes, as `each: line` gives them. */
	const toLineFindings = (
		source: Source,
		lines: Record<string, AgentTestFindingOutcome[]>
	): AgentTestFinding[] =>
		toFindings(
			source,
			Object.fromEntries(
				Object.entries(lines).map(([id, outcomes]) => [
					id,
					outcomes.includes('fail') ? 'fail' : 'warn'
				])
			)
		).map((finding) => ({
			...finding,
			lines: (lines[finding.assertion.id] ?? []).map((outcome, index) => ({
				line: index + 1,
				quote: `line ${index + 1}`,
				outcome
			}))
		}));

	/** Each line of each finding as its assertion id, line number, and outcome. */
	const toLineTriples = (findings: AgentTestFinding[]): string[] =>
		findings.flatMap(({ assertion, lines }) =>
			lines.map(({ line, outcome }) => `${assertion.id}:${line} ${outcome}`)
		);

	test.each<[string, AgentTestGate | undefined, Record<string, AgentTestFindingOutcome[]>]>([
		['no gate, a failing line', undefined, { a: ['warn', 'fail'] }],
		['no gate, warning lines alone', undefined, { a: ['warn', 'warn'] }],
		['a gate met', [{ fail: ['a', 'b'] }], { a: ['fail'], b: ['fail', 'warn'] }],
		['a gate not met', [{ fail: ['a', 'b'] }], { a: ['fail', 'fail'], b: ['warn'] }],
		['a count gate met by warnings', [{ count: { warn: 2 } }], { a: ['warn'], b: ['warn'] }]
	])(
		'the lines of a finding never change the verdict, which is the one its outcomes give: %s',
		(_, gate, lines) => {
			const withLines = toLineFindings(first, lines);
			const without = withLines.map((finding) => ({ ...finding, lines: [] }));
			const gated = new GateOrchestrator();
			expect(gated.run(gate, withLines).failed).toBe(gated.run(gate, without).failed);
			expect(toTriples(gated.run(gate, withLines).findings)).toEqual(
				toTriples(gated.run(gate, without).findings)
			);
		}
	);

	test('on a source the gate passes, every line of a failing finding becomes a warning', () => {
		const findings = toLineFindings(first, { a: ['fail', 'warn'], b: ['warn'] });
		const result = new GateOrchestrator().run([{ fail: ['a', 'b'] }], findings);
		expect(result.failed).toBe(false);
		expect(toLineTriples(result.findings)).toEqual(['a:1 warn', 'a:2 warn', 'b:1 warn']);
	});

	test('on a source the gate fails with warnings alone, every line becomes a failure', () => {
		const findings = toLineFindings(first, { a: ['warn', 'warn'], b: ['warn'] });
		const result = new GateOrchestrator().run([{ warn: ['a', 'b'] }], findings);
		expect(result.failed).toBe(true);
		expect(toLineTriples(result.findings)).toEqual(['a:1 fail', 'a:2 fail', 'b:1 fail']);
	});

	test('where the outcomes stand, each line keeps its own: a warning line under a failing finding stays a warning', () => {
		const findings = toLineFindings(first, { a: ['warn', 'fail'] });
		const result = new GateOrchestrator().run(undefined, findings);
		expect(result.failed).toBe(true);
		expect(result.findings).toEqual(findings);
		expect(toLineTriples(result.findings)).toEqual(['a:1 warn', 'a:2 fail']);
	});
});
