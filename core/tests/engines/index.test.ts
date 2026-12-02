import { describe, expect, test } from 'bun:test';
import { createEngines } from '../../src/engines/index.ts';
import { ENV, validConfig } from '../helpers/fixtures.ts';
import type { AgentTestEnv } from '../../src/engines/types.ts';

/** Runs `create` while every fetch throws, then restores fetch; returns what it built and how many fetches it tried. */
const createOffline = <T>(create: () => T): { created: T; fetches: number } => {
	const original = globalThis.fetch;
	let fetches = 0;
	globalThis.fetch = (() => {
		fetches += 1;
		throw new Error('No network in tests');
	}) as unknown as typeof fetch;
	try {
		const created = create();
		return { created, fetches };
	} finally {
		globalThis.fetch = original;
	}
};

const settings = { decision: validConfig().decision };

describe('createEngines', () => {
	test.each([
		['DECISION_KEY', 'missing', {}],
		['DECISION_KEY', 'empty', { DECISION_KEY: '' }],
		['DECISION_KEY', 'whitespace-only', { DECISION_KEY: '  ' }]
	] as [string, string, AgentTestEnv][])('throws naming %s when it is %s', (variable, _, env) => {
		expect(() => createEngines(settings, env)).toThrow(`Missing environment variable: ${variable}`);
	});

	test('returns the five engines without a network request when the decision key is present', () => {
		const { created, fetches } = createOffline(() => createEngines(settings, ENV));
		expect(Object.keys(created).sort()).toEqual(['count', 'decide', 'glob', 'grep', 'word']);
		for (const engine of Object.values(created)) expect(engine).toBeFunction();
		expect(fetches).toBe(0);
	});

	test('returns a working glob engine', async () => {
		const { glob } = createEngines(settings, ENV);
		expect(await glob('src/a.ts', 'src/**/*.ts')).toBe(1);
		expect(await glob('docs/a.md', 'src/**/*.ts')).toBe(0);
	});

	test('returns a working grep engine', async () => {
		const { grep } = createEngines(settings, ENV);
		expect(await grep('TODO one, TODO two', 'TODO')).toBe(2);
		expect(await grep('nothing here', 'TODO')).toBe(0);
	});

	test('returns a working count engine', async () => {
		const { count } = createEngines(settings, ENV);
		expect(await count('one two\nthree\n', 'lines')).toBe(2);
		expect(await count('one two\nthree\n', 'words')).toBe(3);
		expect(await count('one two\nthree\n', 'chars')).toBe(12);
	});

	test('returns a working word engine', async () => {
		const { word } = createEngines(settings, ENV);
		expect(await word('TODO todo TODOS', 'todo')).toBe(2);
	});

	test('with a usage listener, returns the same five engines offline, and glob, grep, count, and word score as before without calling it', async () => {
		const usages: unknown[] = [];
		const { created, fetches } = createOffline(() =>
			createEngines(settings, ENV, (usage) => usages.push(usage))
		);
		expect(Object.keys(created).sort()).toEqual(['count', 'decide', 'glob', 'grep', 'word']);
		expect(fetches).toBe(0);
		expect(await created.glob('src/a.ts', 'src/**/*.ts')).toBe(1);
		expect(await created.grep('TODO one, TODO two', 'TODO')).toBe(2);
		expect(await created.count('one two\nthree\n', 'words')).toBe(3);
		expect(await created.word('TODO todo TODOS', 'todo')).toBe(2);
		expect(usages).toEqual([]);
	});
});
