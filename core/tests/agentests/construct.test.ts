import { describe, expect, test } from 'bun:test';
import { Agentests } from '../../src/index.ts';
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
		return { created: create(), fetches };
	} finally {
		globalThis.fetch = original;
	}
};

describe('new Agentests', () => {
	test.each([
		['DECISION_KEY', 'missing', {}],
		['DECISION_KEY', 'empty', { DECISION_KEY: '' }],
		['DECISION_KEY', 'blank', { DECISION_KEY: '  ' }]
	] as [string, string, AgentTestEnv][])('throws naming %s when it is %s', (variable, _, env) => {
		expect(() => new Agentests(validConfig(), env)).toThrow(
			`Missing environment variable: ${variable}`
		);
	});

	test('constructs without a network request when the decision key is present', () => {
		const { created, fetches } = createOffline(() => new Agentests(validConfig(), ENV));
		expect(created).toBeInstanceOf(Agentests);
		expect(fetches).toBe(0);
	});

	test('constructs with a usage listener without a network request or a call to it', () => {
		const usages: unknown[] = [];
		const { created, fetches } = createOffline(
			() => new Agentests(validConfig(), ENV, (usage) => usages.push(usage))
		);
		expect(created).toBeInstanceOf(Agentests);
		expect(fetches).toBe(0);
		expect(usages).toEqual([]);
	});
});
