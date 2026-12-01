import { describe, expect, test } from 'bun:test';
import { createGlobEngine } from '../../src/engines/glob.ts';
import { SelectOrchestrator } from '../../src/select/index.ts';
import { InMemorySource, Source } from '../../src/sources/index.ts';
import { stubEngines } from '../helpers/engines.ts';
import type { AgentTestEngines } from '../../src/engines/types.ts';
import type { AgentTestSelect, AgentTestSelector } from '../../src/select/types.ts';
import type { EngineCall } from '../helpers/engines.ts';

/** A source that counts how often its content is opened. */
class CountingSource extends Source {
	public readonly kind = 'file';
	public opens = 0;

	constructor(
		path: string,
		private readonly content: string
	) {
		super(path);
	}

	public readonly open = (): string => {
		this.opens += 1;
		return this.content;
	};
}

/** The engines called, in order. */
const enginesCalled = (calls: EngineCall[]): string[] => calls.map((call) => call.engine);

/** The paths of the selected sources. */
const pathsOf = (sources: Source[]): string[] => sources.map((source) => source.path);

const selectWith = (engines: AgentTestEngines): SelectOrchestrator =>
	new SelectOrchestrator(engines);

const sources = (): InMemorySource[] => [
	new InMemorySource('src/c.ts', 'content c'),
	new InMemorySource('src/a.ts', 'content a'),
	new InMemorySource('src/b.ts', 'content b')
];

const all: AgentTestSelect = { glob: 'src/**/*.ts', grep: 'TODO', decide: 'Is it a service?' };

describe('SelectOrchestrator', () => {
	test('keeps every source in input order and calls no engine when the Test has no select', async () => {
		const { engines, calls } = stubEngines();
		const selected = await selectWith(engines).run(undefined, sources());
		expect(pathsOf(selected)).toEqual(['src/c.ts', 'src/a.ts', 'src/b.ts']);
		expect(calls).toEqual([]);
	});

	test('glob receives the path, grep and decide receive the content, each with its criteria', async () => {
		const { engines, calls } = stubEngines({ glob: () => 1, grep: () => 1, decide: () => 1 });
		await selectWith(engines).run(all, [new InMemorySource('src/a.ts', 'content a')]);
		expect(calls).toEqual([
			{ engine: 'glob', input: 'src/a.ts', criteria: 'src/**/*.ts' },
			{ engine: 'grep', input: 'content a', criteria: 'TODO' },
			{ engine: 'decide', input: 'content a', criteria: 'Is it a service?' }
		]);
	});

	test.each([
		['all pass', 1, 1, 1, true],
		['glob fails', 0, 1, 1, false],
		['grep fails', 1, 0, 1, false],
		['decide fails', 1, 1, 0, false]
	])(
		'selects a source only when every filter present passes: %s',
		async (_, glob, grep, decide, kept) => {
			const { engines } = stubEngines({ glob: () => glob, grep: () => grep, decide: () => decide });
			const selected = await selectWith(engines).run(all, [new InMemorySource('src/a.ts', 'a')]);
			expect(pathsOf(selected)).toEqual(kept ? ['src/a.ts'] : []);
		}
	);

	test.each([
		['glob', { glob: 'src/*.ts' }, ['glob']],
		['grep', { grep: 'TODO' }, ['grep']],
		['decide', { decide: 'Is it a service?' }, ['decide']],
		['glob and decide', { glob: 'src/*.ts', decide: 'Is it a service?' }, ['glob', 'decide']]
	] as [string, AgentTestSelect, string[]][])(
		'runs only the filters the select names: %s',
		async (_, select, engineNames) => {
			const { engines, calls } = stubEngines({ glob: () => 1, grep: () => 1, decide: () => 1 });
			const selected = await selectWith(engines).run(select, [new InMemorySource('src/a.ts', 'a')]);
			expect(pathsOf(selected)).toEqual(['src/a.ts']);
			expect(enginesCalled(calls)).toEqual(engineNames);
		}
	);

	test.each([
		['glob fails', 0, 1, ['glob']],
		['grep finds nothing', 1, 0, ['glob', 'grep']],
		['all pass', 1, 1, ['glob', 'grep', 'decide']]
	])(
		'runs glob, then grep, then decide, and stops at the first failure: %s',
		async (_, glob, grep, engineNames) => {
			const { engines, calls } = stubEngines({
				glob: () => glob,
				grep: () => grep,
				decide: () => 1
			});
			await selectWith(engines).run(all, [new InMemorySource('src/a.ts', 'a')]);
			expect(enginesCalled(calls)).toEqual(engineNames);
		}
	);

	test('a source failing one filter never reaches the later engines while the others go on', async () => {
		const { engines, calls } = stubEngines({
			glob: (path) => (path === 'src/a.ts' ? 0 : 1),
			grep: (content) => (content === 'content b' ? 0 : 1),
			decide: () => 1
		});
		const selected = await selectWith(engines).run(all, sources());
		expect(pathsOf(selected)).toEqual(['src/c.ts']);
		const inputsOf = (engine: string): string[] =>
			calls.filter((call) => call.engine === engine).map((call) => call.input);
		expect(inputsOf('glob')).toEqual(['src/c.ts', 'src/a.ts', 'src/b.ts']);
		expect(inputsOf('grep')).toEqual(['content c', 'content b']);
		expect(inputsOf('decide')).toEqual(['content c']);
	});

	test.each([
		['only glob is selected for and it passes', { glob: 'src/*.ts' }, 1, 0],
		['glob fails before grep', { glob: 'src/*.ts', grep: 'TODO' }, 0, 0],
		['glob fails before decide', { glob: 'src/*.ts', decide: 'Is it a service?' }, 0, 0]
	] as [string, AgentTestSelect, number, number][])(
		'does not open the content unless grep or decide is reached: %s',
		async (_, select, glob, opens) => {
			const { engines } = stubEngines({ glob: () => glob, grep: () => 1, decide: () => 1 });
			const source = new CountingSource('src/a.ts', 'a');
			await selectWith(engines).run(select, [source]);
			expect(source.opens).toBe(opens);
		}
	);

	test.each([
		['grep', { grep: 'TODO' }],
		['decide', { decide: 'Is it a service?' }]
	] as [string, AgentTestSelect][])('opens the content when %s is reached', async (_, select) => {
		const { engines } = stubEngines({ grep: () => 1, decide: () => 1 });
		const source = new CountingSource('src/a.ts', 'a');
		await selectWith(engines).run(select, [source]);
		expect(source.opens).toBeGreaterThan(0);
	});

	test.each([
		[0, false],
		[0.49, false],
		[0.5, true],
		[1, true]
	])(
		'decide with score %p selects: %p, keeping a source that scores at least 0.5',
		async (score, kept) => {
			const { engines } = stubEngines({ decide: () => score });
			const selected = await selectWith(engines).run({ decide: 'Is it a service?' }, [
				new InMemorySource('src/a.ts', 'a')
			]);
			expect(pathsOf(selected)).toEqual(kept ? ['src/a.ts'] : []);
		}
	);

	test('keeps input order among many sources whose engines finish out of order', async () => {
		const many = Array.from(
			{ length: 20 },
			(_, index) => new InMemorySource(`src/${index}.ts`, `${index}`)
		);
		const { engines } = stubEngines({
			decide: async (content) => {
				const index = Number(content);
				await new Promise((resolve) => setTimeout(resolve, 20 - index));
				return index % 3 === 0 ? 0 : 1;
			}
		});
		const selected = await selectWith(engines).run({ decide: 'Is it a service?' }, many);
		const expected = many.filter((_, index) => index % 3 !== 0).map((source) => source.path);
		expect(pathsOf(selected)).toEqual(expected);
	});
});

/** Sources under `content/`, `emails/`, and `docs/`, in an order that is not by selector. */
const mixed = (): InMemorySource[] => [
	new InMemorySource('emails/b.md', 'email b'),
	new InMemorySource('docs/c.md', 'doc c'),
	new InMemorySource('content/a.md', 'content a'),
	new InMemorySource('emails/a.md', 'email a')
];

/** The two selectors of the issue: Markdown under `content/` and under `emails/`. */
const contentAndEmails: AgentTestSelector[] = [
	{ id: 'content', glob: 'content/**/*.md' },
	{ id: 'emails', glob: 'emails/**/*.md' }
];

/** The real glob engine, recorded through the stub, so selectors choose by their own patterns. */
const realGlob = createGlobEngine();

describe('SelectOrchestrator with several selectors', () => {
	test.each<[string, AgentTestSelect]>([
		['glob, grep, and decide', all],
		['glob only', { glob: 'src/*.ts' }],
		['grep and decide', { grep: 'TODO', decide: 'Is it a service?' }]
	])(
		'a map of %s selects the same sources with the same engine calls as a one-selector list',
		async (_, map) => {
			const implementations = {
				glob: (path: string) => Number(path !== 'src/a.ts'),
				grep: (content: string) => Number(content !== 'content b'),
				decide: () => 1
			};
			const fromMap = stubEngines(implementations);
			const fromList = stubEngines(implementations);
			const mapped = await selectWith(fromMap.engines).run(map, sources());
			const listed = await selectWith(fromList.engines).run([{ id: 'only', ...map }], sources());
			expect(pathsOf(listed)).toEqual(pathsOf(mapped));
			expect(fromList.calls).toEqual(fromMap.calls);
		}
	);

	test('selects a source when at least one selector selects it, in input order, each once', async () => {
		const { engines } = stubEngines({ glob: realGlob });
		const selected = await selectWith(engines).run(contentAndEmails, mixed());
		expect(pathsOf(selected)).toEqual(['emails/b.md', 'content/a.md', 'emails/a.md']);
	});

	test('a source two selectors select is kept once, at its input position', async () => {
		const { engines } = stubEngines({ glob: realGlob });
		const overlapping: AgentTestSelector[] = [
			{ id: 'emails', glob: 'emails/**' },
			{ id: 'markdown', glob: '**/*.md' },
			{ id: 'launch', glob: 'emails/b.md' }
		];
		const selected = await selectWith(engines).run(overlapping, mixed());
		expect(pathsOf(selected)).toEqual(['emails/b.md', 'docs/c.md', 'content/a.md', 'emails/a.md']);
	});

	test('the order of the selectors does not change the order of the sources', async () => {
		const { engines } = stubEngines({ glob: realGlob });
		const reversed = [...contentAndEmails].reverse();
		const selected = await selectWith(engines).run(reversed, mixed());
		expect(pathsOf(selected)).toEqual(['emails/b.md', 'content/a.md', 'emails/a.md']);
	});

	test('each selector applies its own filters: a grep of one selector does not narrow another', async () => {
		const { engines } = stubEngines({
			glob: realGlob,
			grep: (content) => Number(content.includes('a'))
		});
		const narrowed: AgentTestSelector[] = [
			{ id: 'content', glob: 'content/**', grep: 'a' },
			{ id: 'emails', glob: 'emails/**' },
			{ id: 'docs', glob: 'docs/**', grep: 'a' }
		];
		const selected = await selectWith(engines).run(narrowed, mixed());
		expect(pathsOf(selected)).toEqual(['emails/b.md', 'content/a.md', 'emails/a.md']);
	});

	test('a source no selector selects is left out', async () => {
		const { engines } = stubEngines({ glob: () => 0 });
		const selected = await selectWith(engines).run(contentAndEmails, mixed());
		expect(selected).toEqual([]);
	});

	test('a selector without decide that selects the source spares every decide, wherever it is in the list', async () => {
		const { engines, calls } = stubEngines({ glob: () => 1, decide: () => 1 });
		const selectors: AgentTestSelector[] = [
			{ id: 'services', decide: 'Is it a service?' },
			{ id: 'sources', glob: 'src/**' }
		];
		const selected = await selectWith(engines).run(selectors, [
			new InMemorySource('src/a.ts', 'a')
		]);
		expect(pathsOf(selected)).toEqual(['src/a.ts']);
		expect(enginesCalled(calls)).toEqual(['glob']);
	});

	test('decide runs only for the selectors whose glob and grep the source passes', async () => {
		const { engines, calls } = stubEngines({ glob: realGlob, decide: () => 0 });
		const selectors: AgentTestSelector[] = [
			{ id: 'content', glob: 'content/**', decide: 'Is it marketing copy?' },
			{ id: 'emails', glob: 'emails/**', decide: 'Is it sent to customers?' }
		];
		await selectWith(engines).run(selectors, [new InMemorySource('content/a.md', 'content a')]);
		expect(calls.filter((call) => call.engine === 'decide')).toEqual([
			{ engine: 'decide', input: 'content a', criteria: 'Is it marketing copy?' }
		]);
	});

	test.each([
		['the first decide selects it', [1, 1, 1], 1, true],
		['only the second selects it', [0, 1, 1], 2, true],
		['none selects it', [0, 0, 0], 3, false]
	])(
		'decide runs in selector order and stops once one selects the source: %s',
		async (_, scores, decides, kept) => {
			const questions = ['First?', 'Second?', 'Third?'];
			const { engines, calls } = stubEngines({
				decide: (_input, criteria) => scores[questions.indexOf(criteria as string)]!
			});
			const selectors = questions.map((decide, index) => ({ id: `s-${index}`, decide }));
			const selected = await selectWith(engines).run(selectors, [new InMemorySource('a.md', 'a')]);
			expect(pathsOf(selected)).toEqual(kept ? ['a.md'] : []);
			expect(calls.map(({ criteria }) => criteria)).toEqual(questions.slice(0, decides));
		}
	);

	test('the same decide in several selectors is asked once per source', async () => {
		const { engines, calls } = stubEngines({ glob: () => 1, decide: () => 0 });
		const selectors: AgentTestSelector[] = [
			{ id: 'content', glob: 'content/**', decide: 'Is it customer copy?' },
			{ id: 'emails', glob: 'emails/**', decide: 'Is it customer copy?' },
			{ id: 'listed', glob: 'docs/**', decide: ['Is it customer copy?'] }
		];
		await selectWith(engines).run(selectors, [new InMemorySource('a.md', 'a')]);
		expect(
			calls.filter((call) => call.engine === 'decide').map(({ criteria }) => criteria)
		).toEqual(['Is it customer copy?', ['Is it customer copy?']]);
	});

	test('with N selectors that each decide and none selects, a source costs N model calls at most, and the others none', async () => {
		const { engines, calls } = stubEngines({ glob: realGlob, decide: () => 0 });
		const selectors: AgentTestSelector[] = [
			{ id: 'a', glob: '**/*.md', decide: 'First?' },
			{ id: 'b', glob: '**/*.md', decide: 'Second?' },
			{ id: 'c', glob: 'emails/**', decide: 'Third?' }
		];
		await selectWith(engines).run(selectors, mixed());
		const decidesOn = (input: string): number =>
			calls.filter((call) => call.engine === 'decide' && call.input === input).length;
		expect(decidesOn('email b')).toBe(3);
		expect(decidesOn('doc c')).toBe(2);
		expect(decidesOn('content a')).toBe(2);
	});

	test('does not open the content when no selector reaches grep or decide', async () => {
		const { engines } = stubEngines({ glob: realGlob, grep: () => 1, decide: () => 1 });
		const source = new CountingSource('src/a.ts', 'a');
		const selectors: AgentTestSelector[] = [
			{ id: 'docs', glob: 'docs/**', grep: 'TODO' },
			{ id: 'emails', glob: 'emails/**', decide: 'Is it sent?' },
			{ id: 'sources', glob: 'src/**' }
		];
		await selectWith(engines).run(selectors, [source]);
		expect(source.opens).toBe(0);
	});
});
