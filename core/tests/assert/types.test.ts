import { expect, test } from 'bun:test';
import { assertionSchema } from '../../src/assert/types.ts';
import { findingSchema } from '../../src/assert/findings/types.ts';
import { gateResultSchema } from '../../src/gate/types.ts';

const base = { id: 'refund', description: 'Requests a refund.' };

test('check selects the right rule shape without changing YAML syntax', () => {
	for (const rule of [
		{ check: 'judge', flag: { threshold: 0.8 } },
		{ check: 'structure', clear: { includes: ['README.md'] } },
		{ check: '/refund/', flag: { min: 1 } },
		{ check: 'lines', clear: { exact: 0 } },
		{ check: 'words', clear: { max: 2 } },
		{ check: 'chars', flag: { min: 3 } }
	]) {
		const input = { ...base, ...rule };
		expect(assertionSchema.parse(input)).toMatchObject(input);
	}
});

test('rejects unknown checks and rules belonging to other assertions', () => {
	for (const rule of [
		{ check: 'missing' },
		{ flag: { min: 1 } },
		{ check: 'words', clear: { threshold: 0.3 } },
		{ check: 'structure', flag: { max: 3 } },
		{ check: 'structure', clear: { only: ['a'] }, flag: { includes: ['b'] } },
		{ check: '/refund/', flag: { examples: ['refund'] } },
		{ check: 'lines' },
		{ check: 'words', flag: { min: 3, max: 1 } }
	])
		expect(assertionSchema.safeParse({ ...base, ...rule }).success).toBe(false);
});

test('incomplete assertions retain evidence and cannot claim a decision', () => {
	const partial = { id: 'refund', status: 'incomplete', evidence: [{ quote: 'refund' }] } as const;
	expect(findingSchema.parse(partial).evidence).toEqual([{ quote: 'refund' }]);
	expect(findingSchema.safeParse({ ...partial, outcome: 'flag' }).success).toBe(false);
	expect(findingSchema.safeParse({ id: 'refund', status: 'complete' }).success).toBe(false);
	const gate = { status: 'incomplete', conditions: [{ id: 'refund', status: 'incomplete' }] };
	expect(gateResultSchema.parse(gate).outcome).toBeUndefined();
	expect(gateResultSchema.safeParse({ ...gate, outcome: 'clear' }).success).toBe(false);
	const contradictory = { ...gate, status: 'complete', outcome: 'clear' };
	expect(gateResultSchema.safeParse(contradictory).success).toBe(false);
	const complete = { id: 'refund', status: 'complete', outcome: 'warn' } as const;
	expect(gateResultSchema.parse({ ...complete, conditions: [complete] }).outcome).toBe('warn');
});
