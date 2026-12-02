import { describe, expect, test } from 'bun:test';
import { createCountEngine } from '../../src/engines/count.ts';
import { createDecideEngine } from '../../src/engines/decide.ts';
import { createGlobEngine } from '../../src/engines/glob.ts';
import { createGrepEngine } from '../../src/engines/grep.ts';
import { createWordEngine } from '../../src/engines/word.ts';
import { SelectOrchestrator } from '../../src/select/index.ts';
import { InMemorySource, Source } from '../../src/sources/index.ts';
import { stubEngines } from '../helpers/engines.ts';
import { ENV, validConfig } from '../helpers/fixtures.ts';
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

	test('with N selectors that each decide on one text criterion and none selects, a source reaches the decide engine N times at most, once per selector whose glob it passes', async () => {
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

describe('SelectOrchestrator with count', () => {
	/** Stub engines with the real glob, grep, count, and word engines; decide answers `decide`. */
	const offline = (decide?: () => number) =>
		stubEngines({
			glob: realGlob,
			grep: createGrepEngine(),
			count: createCountEngine(),
			word: createWordEngine(),
			...(decide ? { decide } : {})
		});

	const files = (): InMemorySource[] => [
		new InMemorySource('docs/short.md', 'one\ntwo\n'),
		new InMemorySource('docs/long.md', 'one\ntwo\nthree\nfour\n'),
		new InMemorySource('src/long.ts', 'a\nb\nc\nd\n')
	];

	test('a count alone selects the sources whose whole content keeps its bounds, with no model call', async () => {
		const { engines, calls } = offline();
		const selected = await selectWith(engines).run({ count: { lines: { min: 3 } } }, files());
		expect(pathsOf(selected)).toEqual(['docs/long.md', 'src/long.ts']);
		expect(enginesCalled(calls)).toEqual(['count', 'count', 'count']);
	});

	test('count runs after glob and grep, on the whole content, and before decide', async () => {
		const { engines, calls } = offline(() => 1);
		const select: AgentTestSelect = {
			glob: 'docs/**',
			grep: 'two',
			count: { lines: { min: 3 } },
			decide: 'Is it a guide?'
		};
		const selected = await selectWith(engines).run(select, files());
		expect(pathsOf(selected)).toEqual(['docs/long.md']);
		expect(calls).toEqual([
			{ engine: 'glob', input: 'docs/short.md', criteria: 'docs/**' },
			{ engine: 'glob', input: 'docs/long.md', criteria: 'docs/**' },
			{ engine: 'glob', input: 'src/long.ts', criteria: 'docs/**' },
			{ engine: 'grep', input: 'one\ntwo\n', criteria: 'two' },
			{ engine: 'grep', input: 'one\ntwo\nthree\nfour\n', criteria: 'two' },
			{ engine: 'count', input: 'one\ntwo\n', criteria: 'lines' },
			{ engine: 'count', input: 'one\ntwo\nthree\nfour\n', criteria: 'lines' },
			{ engine: 'decide', input: 'one\ntwo\nthree\nfour\n', criteria: 'Is it a guide?' }
		]);
	});

	test('a selector with a count and no decide that keeps the source spares the decide of another selector', async () => {
		const { engines, calls } = offline(() => 1);
		const selectors: AgentTestSelector[] = [
			{ id: 'asked', glob: 'docs/**', decide: 'Is it a guide?' },
			{ id: 'long', count: { lines: { min: 3 } } }
		];
		const selected = await selectWith(engines).run(selectors, [
			new InMemorySource('docs/long.md', 'one\ntwo\nthree\n')
		]);
		expect(pathsOf(selected)).toEqual(['docs/long.md']);
		expect(enginesCalled(calls)).not.toContain('decide');
	});

	test('mentions in select count the whole content', async () => {
		const { engines } = offline();
		const selected = await selectWith(engines).run(
			{ count: { mentions: { word: 'TODO', min: 2 } } },
			[
				new InMemorySource('a.ts', '// TODO one\n// todo two\n'),
				new InMemorySource('b.ts', '// TODO one\n')
			]
		);
		expect(pathsOf(selected)).toEqual(['a.ts']);
	});
});

/**
 * Runs `run` with the real decide engine while every fetch is answered in this process, never
 * reaching the network, with `probability` for each question; returns what `run` returned and the
 * requests the engine sent, each one model call, then restores fetch.
 */
const withCountedModelCalls = async <T>(
	probability: number,
	run: (decide: AgentTestEngines['decide']) => Promise<T>
): Promise<{ result: T; requests: string[] }> => {
	const original = globalThis.fetch;
	const requests: string[] = [];
	globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
		const body = JSON.parse(String(init?.body)) as { questions: { name: string }[] };
		requests.push(String(init?.body));
		return Response.json({
			answers: body.questions.map(({ name }) => ({ type: 'predicate', name, probability }))
		});
	}) as unknown as typeof fetch;
	try {
		const result = await run(createDecideEngine(validConfig().decision, ENV));
		return { result, requests };
	} finally {
		globalThis.fetch = original;
	}
};

describe('SelectOrchestrator model calls with the real decide engine', () => {
	const CRITERIA = ['Is it marketing copy?', 'Is it a legal notice?'];

	test('a decide of k criteria shared by two selectors costs k model calls for one source, not one', async () => {
		const selectors: AgentTestSelector[] = [
			{ id: 'content', glob: '**/*.md', decide: CRITERIA },
			{ id: 'emails', glob: 'emails/**', decide: CRITERIA }
		];
		const { result, requests } = await withCountedModelCalls(0, async (decide) => {
			const { engines } = stubEngines({ glob: realGlob, decide });
			return selectWith(engines).run(selectors, [new InMemorySource('emails/a.md', 'email a')]);
		});
		expect(result).toEqual([]);
		expect(requests).toHaveLength(CRITERIA.length);
		expect(CRITERIA.every((criterion) => requests.some((body) => body.includes(criterion)))).toBe(
			true
		);
	});

	test.each<[string, AgentTestSelect, number]>([
		['a map with a text decide', { decide: 'Is it copy?' }, 1],
		['a map with a list decide', { decide: CRITERIA }, 2],
		[
			'two selectors with distinct decides of one and two criteria',
			[
				{ id: 'a', decide: 'Is it copy?' },
				{ id: 'b', decide: CRITERIA }
			],
			3
		],
		[
			'three selectors sharing one list decide and adding a text one',
			[
				{ id: 'a', decide: CRITERIA },
				{ id: 'b', decide: CRITERIA },
				{ id: 'c', decide: 'Is it copy?' }
			],
			3
		]
	])(
		'when no decide keeps the source, it costs one model call per criterion of each distinct decide, the documented bound: %s',
		async (_, select, bound) => {
			const { requests } = await withCountedModelCalls(0, async (decide) => {
				const { engines } = stubEngines({ decide });
				return selectWith(engines).run(select, [new InMemorySource('a.md', 'a')]);
			});
			expect(requests).toHaveLength(bound);
		}
	);
});

/** A directory-kind source with the given listing, as a directory source's text. */
class ListingSource extends Source {
	public readonly kind = 'directory';

	constructor(
		path: string,
		private readonly listing: string
	) {
		super(path);
	}

	public readonly open = (): string => this.listing;
}

describe('SelectOrchestrator ignore marker', () => {
	const marked = (content: string): InMemorySource[] => [
		new InMemorySource('src/marked.ts', content),
		new InMemorySource('src/plain.ts', 'const a = 1;')
	];

	test.each([
		['a line comment', '// ignore-agentests-brand\nconst a = 1;'],
		['a hash comment', '# ignore-agentests-brand\nA = 1'],
		['an HTML comment with spaces', '<!-- ignore-agentests-brand -->\n# Title'],
		['an HTML comment without spaces', '<!--ignore-agentests-brand-->\n# Title'],
		['a block comment', '/* ignore-agentests-brand */\nconst a = 1;'],
		['a trailing comment on a code line', 'const a = 1; // ignore-agentests-brand'],
		['bare text in prose', 'Copy that ignore-agentests-brand turns off.'],
		['the last text, with no final line break', 'const a = 1;\n// ignore-agentests-brand'],
		['a reason after two hyphens', '// ignore-agentests-brand -- legacy copy'],
		['a reason right after two hyphens', '// ignore-agentests-brand--legacy copy'],
		['a reason after a colon', '// ignore-agentests-brand: legacy copy'],
		['the marker twice', '// ignore-agentests-brand\n// ignore-agentests-brand\n']
	])('a file holding the marker of the Test is not selected: %s', async (_, content) => {
		const { engines } = stubEngines();
		const selected = await selectWith(engines).run(undefined, marked(content), 'brand');
		expect(pathsOf(selected)).toEqual(['src/plain.ts']);
	});

	test.each([
		['the marker of another Test', '// ignore-agentests-other'],
		['the marker of a longer id that starts with this one', '// ignore-agentests-brand-voice'],
		['the marker with letters glued after the id', '// ignore-agentests-brandx'],
		['the marker with an underscore after the id', '// ignore-agentests-brand_x'],
		['the marker with a word glued before it', '// no-ignore-agentests-brand'],
		['the marker with a letter glued before it', '// xignore-agentests-brand'],
		['the marker in another case', '// IGNORE-AGENTESTS-BRAND'],
		['the marker without the Test id', '// ignore-agentests'],
		['an eslint-disable comment', '/* eslint-disable */'],
		['the old prefix only', '// ignore-brand']
	])(
		'a file without the whole marker of the Test is selected as before: %s',
		async (_, content) => {
			const { engines } = stubEngines();
			const selected = await selectWith(engines).run(undefined, marked(content), 'brand');
			expect(pathsOf(selected)).toEqual(['src/marked.ts', 'src/plain.ts']);
		}
	);

	test('the marker of a shorter id that this one starts with does not turn this Test off', async () => {
		const { engines } = stubEngines();
		const selected = await selectWith(engines).run(
			undefined,
			marked('// ignore-agentests-brand'),
			'brand-voice'
		);
		expect(pathsOf(selected)).toEqual(['src/marked.ts', 'src/plain.ts']);
	});

	test('without a Test id, the marker changes nothing', async () => {
		const { engines } = stubEngines();
		const selected = await selectWith(engines).run(undefined, marked('// ignore-agentests-brand'));
		expect(pathsOf(selected)).toEqual(['src/marked.ts', 'src/plain.ts']);
	});

	test('a directory is never ignored, whatever its listing holds', async () => {
		const { engines } = stubEngines();
		const sources = [new ListingSource('src', '\t- "src/ignore-agentests-brand" of kind "file"')];
		const selected = await selectWith(engines).run(undefined, sources, 'brand');
		expect(pathsOf(selected)).toEqual(['src']);
	});

	test('an ignored file never reaches a select decide, and other files reach it as before', async () => {
		const { engines, calls } = stubEngines({ glob: () => 1, decide: () => 1 });
		const select: AgentTestSelect = { glob: 'src/**', decide: 'Is it a service?' };
		const selected = await selectWith(engines).run(
			select,
			marked('// ignore-agentests-brand'),
			'brand'
		);
		expect(pathsOf(selected)).toEqual(['src/plain.ts']);
		expect(calls.filter(({ engine }) => engine === 'decide')).toEqual([
			{ engine: 'decide', input: 'const a = 1;', criteria: 'Is it a service?' }
		]);
	});

	test('the engine calls of a file without the marker are the same with and without a Test id', async () => {
		const select: AgentTestSelector[] = [
			{ id: 'a', glob: 'src/**', grep: 'const' },
			{ id: 'b', decide: 'Is it a service?' }
		];
		const run = async (id?: string): Promise<EngineCall[]> => {
			const { engines, calls } = stubEngines({ glob: () => 1, grep: () => 0, decide: () => 1 });
			await selectWith(engines).run(select, marked('// ignore-agentests-other'), id);
			return calls;
		};
		expect(await run('brand')).toEqual(await run());
	});

	test('an ignored file passing a selector without decide is not selected, by any selector', async () => {
		const { engines, calls } = stubEngines({ glob: () => 1, decide: () => 1 });
		const select: AgentTestSelector[] = [
			{ id: 'a', glob: 'src/**' },
			{ id: 'b', decide: 'Is it a service?' }
		];
		const selected = await selectWith(engines).run(
			select,
			[new InMemorySource('src/marked.ts', '// ignore-agentests-brand')],
			'brand'
		);
		expect(selected).toEqual([]);
		expect(enginesCalled(calls)).toEqual(['glob']);
	});

	test('content is read for the marker only once a selector would keep the source or ask a decide', async () => {
		const { engines } = stubEngines({ glob: (path) => Number(path === 'src/kept.ts') });
		const rejected = new CountingSource('lib/rejected.ts', '// ignore-agentests-brand');
		const kept = new CountingSource('src/kept.ts', 'const a = 1;');
		const selected = await selectWith(engines).run({ glob: 'src/**' }, [rejected, kept], 'brand');
		expect(pathsOf(selected)).toEqual(['src/kept.ts']);
		expect(rejected.opens).toBe(0);
		expect(kept.opens).toBe(1);
	});
});

describe('SelectOrchestrator ignore marker with an id a library caller gives', () => {
	test.each([
		['the marker written as given', '// ignore-agentests-a.b+(c)', []],
		['text the id would match as a pattern', '// ignore-agentests-aXbbc', ['src/a.ts']]
	])('an id holding pattern syntax is matched as written: %s', async (_, content, paths) => {
		const { engines } = stubEngines();
		const sources = [new InMemorySource('src/a.ts', content)];
		const selected = await selectWith(engines).run(undefined, sources, 'a.b+(c)');
		expect(pathsOf(selected)).toEqual(paths);
	});

	test('an id that is not a valid pattern does not throw', async () => {
		const { engines } = stubEngines();
		const sources = [new InMemorySource('src/a.ts', '// ignore-agentests-x[')];
		expect(pathsOf(await selectWith(engines).run(undefined, sources, 'x['))).toEqual([]);
	});
});
