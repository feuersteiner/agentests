import { expect, test } from 'bun:test';
import { Judgy } from 'judgy';
import { FileKindEnum, chain } from 'simpfs';
import { definitionSchema } from '../src/load/types.ts';
import { providerNameSchema } from '../src/project/providers/types.ts';
import { scopeSchema, targetSchema } from '../src/select/scope/types.ts';
import type { Definition, Scope } from '../types.ts';

test('a definition defaults to judge and preserves nested gates', () => {
	const rule: Definition = {
		id: 'support',
		title: 'Support',
		target: 'text',
		assert: [{ id: 'refund', description: 'Requests a refund.' }],
		gate: { any: [{ all: ['refund'] }] }
	};
	const parsed = definitionSchema.parse(rule);
	expect(parsed.assert[0]?.check).toBe('judge');
	expect(parsed.gate).toEqual(rule.gate);
	const invalid = { ...rule, gate: { any: [{ all: [1] }] } };
	expect(definitionSchema.safeParse(invalid).success).toBe(false);
});

test('targets match exactly the simpfs kinds', () => {
	expect(targetSchema.options).toEqual(Object.values(FileKindEnum));
	expect(targetSchema.parse('directory')).toBe(FileKindEnum.Directory);
	for (const alias of ['dir', 'file']) expect(targetSchema.safeParse(alias).success).toBe(false);
});

test('Git scopes go directly to simpfs, all skips Git', () => {
	const scopes: Scope[] = ['changed', 'staged', { base: 'main' }, 'all'];
	for (const scope of scopes) {
		const parsed = scopeSchema.parse(scope);
		expect(parsed).toEqual(scope);
		if (parsed !== 'all') expect(chain().git(parsed)).toBeDefined();
	}
	expect(scopeSchema.safeParse({ base: '' }).success).toBe(false);
});

test('provider names come from Judgy factories', () => {
	expect(Object.keys(Judgy)).toEqual(providerNameSchema.options);
	expect(providerNameSchema.parse('customLuna')).toBe('customLuna');
	for (const name of ['prototype', 'constructor', 'unknown'])
		expect(providerNameSchema.safeParse(name).success).toBe(false);
});
