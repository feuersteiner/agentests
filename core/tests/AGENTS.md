# tests agent guide

## Layout

- One folder per `src/` folder (`loader/`, `engines/`, `sources/`, `scope/`, `count/`, `select/`, `assert/`, `gate/`, `eval/`), plus `cli/` for the commands, `agentests/` for `Agentests`, `package/` for the public exports and the Node-only rule, and `helpers/` for the shared helpers below.
- `models/`: a fixture repository of real Tests for the owner's paid model runs, not a suite; see its `AGENTS.md`.
- Test files are kebab-case `*.test.ts`; no snapshot files.

## Rules

- Never reach a model or any network: stub `decide` with `stubEngines` or `StubAgentests`; a CLI run that reaches the decision model points the config at `inDecisionServer`.
- Never read `process.env` or the root `.env`; pass explicit environment maps such as `ENV`.
- Temporary files and repositories live under the OS temp directory, never in the repository; clean up even on failure, through `inTempDir` and `inTempRepo`.
- Always restore the working directory after changing it.
- A source bug, or code that differs from its doc comment or a guide, is never fixed or hidden here: write the documented behavior as `test.failing` with a one-line comment, and report it.

## Running

- `bun run test` (root or `core/`) builds `dist/`, then runs `bun test ./tests`. Do not run `bun test` from the repository root: Bun loads the working directory's `.env` into `process.env`.
- `bun test` runs every file in one process, one file after another, and each file's tests in order; globals, `process.env`, and the working directory carry over between files, so leave them as you found them.
- `bun test` skips dot-folders, so nothing under `models/.agents/` runs.
- `bun run check` type-checks the tests; `tsconfig.build.json` leaves them out of `dist/` and the package.
- The pre-push hook runs the suite without `GIT_DIR`, `GIT_WORK_TREE`, and `GIT_INDEX_FILE`: Git exports them to hooks, and the scope orchestrator's Git calls would follow them to this repository instead of the temp one.

## Helpers

`temp.ts`

- `makeTempDir = (): string` and `removeDir = (dir: string): void`: a fresh real path under the OS temp directory, and its removal.
- `writeFiles = (root: string, files: Record<string, string>): void`: relative path to content, parents created.

```ts
const dir = makeTempDir();
writeFiles(dir, { 'a/b/c.txt': 'hi' });
```

- `inTempDir = async <T>(files: Record<string, string>, run: (dir: string) => T | Promise<T>): Promise<T>`: runs inside a fresh directory holding `files`, then always restores the working directory and removes it.

```ts
const result = await inTempDir({ 'a.txt': 'a' }, (dir) => {
	return readFileSync('a.txt', 'utf8');
```

`git.ts`: Git runs without the developer's global or system config, and without inherited `GIT_*` variables, such as the author a Git hook exports.

- `git = (cwd: string, ...args: string[]): string`: trimmed stdout; throws on failure.
- `initRepo = (cwd: string): void` and `commitAll = (cwd: string, message?: string): void`: a repository on `main` with a local identity; stages everything and commits.

```ts
initRepo(dir);
commitAll(dir, 'first');
```

- `inTempRepo = async <T>(files: Record<string, string>, run: (dir: string) => T | Promise<T>): Promise<T>`: `inTempDir` plus `initRepo` and one commit of `files`.

```ts
await inTempRepo({ 'a.txt': 'a' }, (dir) => {
	expect(git(dir, 'branch', '--show-current')).toBe('main');
```

`fixtures.ts`

- `ENV: AgentTestEnv`: a fake value for `DECISION_KEY`, the key variable `validConfig` names.
- `validConfig = (overrides?: Partial<AgentTestConfig>): AgentTestConfig`: a `.invalid` decision model URL and the loader's default `ignore`.
- `validTest = (overrides?: Partial<AgentTestDefinition>): AgentTestDefinition`: id `no-todo`, the loader's default thresholds, select glob `src/**/*.ts`, one assertion `no-todo` with grep `TODO`, error `Remove the TODO.`, and `each: file`, so it judges whole files as every Test did before `each`; a test of line-by-line judgment sets `each: line` or writes `test.yaml` text without `each`.
- `toYaml = (value: unknown): string`.
- `configFile = (overrides?: Partial<AgentTestConfig>): Record<string, string>`: the file map holding `agentests.config.yaml`.
- `testFolder = (test: AgentTestDefinition, evals?: Record<string, { expect: AgentTestOutcome; files: Record<string, string> }>, rule?: string): Record<string, string>`: the file map of `.agents/tests/<id>/`: `test.yaml`, `TEST.md` when `rule` is given, and each eval's `eval.yaml` and files.

```ts
const evals = { clean: { expect: 'pass' as const, files: { 'src/a.ts': 'ok' } } };
const files = { ...configFile(), ...testFolder(validTest(), evals, 'No TODO.') };
```

`engines.ts`

- `stubEngines = (implementations?: Partial<Record<keyof AgentTestEngines, (input: string, criteria: AgentTestParam) => number | Promise<number>>>): { engines: AgentTestEngines; calls: EngineCall[] }`: records every call as `{ engine, input, criteria }` in order; an engine without an implementation rejects, so `await expect(...).rejects.toThrow()`.

```ts
const { engines, calls } = stubEngines({ grep: () => 2 });
await expect(engines.decide('text', 'Is it fine?')).rejects.toThrow('no implementation');
```

`agentests.ts`

- `class StubAgentests extends Agentests`, `constructor(config: AgentTestConfig, stubs: Partial<AgentTestEngines> = {}, onLog?: AgentTestLogListener)`: the real `Agentests` built with `ENV` and `onLog`, which receives its progress lines, so `config` must name `DECISION_KEY`; the given engines replace the real ones, `decide` not given rejects, `glob`, `grep`, `count`, and `word` stay real unless given. Every assertion without a `count` that a source reaches past its `grep` calls `decide`, so a run with findings from such assertions stubs it; an assertion with a `count` never does.

```ts
await expect(new StubAgentests(validConfig()).run({ kind: 'all' })).rejects.toThrow(
	'decide is not stubbed'
);
const results = await new StubAgentests(validConfig(), { decide: async () => 0 }).run({
	kind: 'all'
});
```

`decisions.ts`

- `inDecisionServer = async <T>(probability: number, run: (url: string) => T | Promise<T>, usage?: DecisionUsage): Promise<T>`: runs with the base URL, on `localhost`, of a stub of the OpenAI decisions endpoint answering every question with `probability`, then always stops it. Given `usage`, `{ input_tokens, output_tokens }`, every answer carries it, as the OpenAI decisions API reports usage, and the first requests answer last, so concurrent answers arrive out of order; without it, answers carry no usage. It runs in a child process, since `runCli` blocks the test's own; a config whose `decision.url` is that URL lets the built CLI reach `decide` without a model or the network.

```ts
await inDecisionServer(0, (url) =>
	inTempRepo(
		{ ...configFile({ decision: { ...validConfig().decision, url } }), 'src/a.ts': '// TODO\n' },
		(dir) => {
			expect(runCli(['run'], { cwd: dir, env: KEYS }).exitCode).toBe(1);
		}
	)
);
```

`cli.ts`

- `runCli = (args: string[], options: { cwd: string; env?: Record<string, string> }): { exitCode: number; stdout: string; stderr: string; lines: string[] }`: runs the built `dist/cli/index.js` on Node in `cwd`, which is required; the child gets only `PATH`, `HOME`, and `env`, plus the `.env` of `cwd` the CLI loads itself; its stdout is a pipe, so it holds no banner; `lines` is the non-empty lines of `stdout`. Throws when `dist/` is missing or `cwd` is the repository or inside it (compared on real paths), where a real `.env` could be loaded; a temp directory with its own placeholder `.env` is allowed.

```ts
const result = runCli(['list'], { cwd: dir });
expect(result.lines).toEqual(['no-todo  No TODO']);
```

- `runNode = (script: string, env?: Record<string, string>): string`: runs an ES module `script` on Node in the OS temp directory, the child seeing only `PATH`, `HOME`, and `env`; `{{dist}}` in the script stands for the URL of the built `dist/` folder, so it can import the built package, as when a test pins a result on Node that the suite also checks under Bun. Returns the trimmed stdout; throws when Node exits non-zero or `dist/` is missing.

```ts
const out = runNode(
	"import { createCountEngine } from '{{dist}}src/engines/count.js'; console.log(await createCountEngine()('a b', 'words'));"
);
expect(out).toBe('2');
```
