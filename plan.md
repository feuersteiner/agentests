# V2 plan (issue #133)

Built from scratch, one additive step at a time. The old code on `main` is reference only. Small diffs, one concern each. No unit tests: only top-level CLI fixture tests, from the CLI step on.

Decision calls go through `judgy@1`. It owns the providers, the batching of every question about one text into one request, two retries, and the token count per request, so no step builds them. Fixture tests point `decision` at a local fake endpoint through `customSystemOne`.

✅ done · 🟥 not done yet

- 🟥 **Skeleton and loader:** the package, the config schema (`ignore`, and `decision`: one of judgy's providers, `jev`, `luna`, `google`, `clef`, `customSystemOne` or `customLuna`, with `model`, `apiKeyEnv`, and `accountId`, `url` or `headers` where that provider takes them) and the full v2 test.yaml schema, read in this order: `id`, `title`, `target` (`file` or `dir`), `assumes`, `thresholds`, `select` (`{ id, from, matches?, is? }`), `assert` (`{ id, expect, error, matches?, each?, assumes? }`), `gate` (always last).
- ✅ **Sources and scope:** files, folders, ignore globs, through `simpfs`. Until it is published, `core/tsconfig.json` resolves `simpfs` to the stand-in in `core/mocks/simpfs/`. The Git scopes (`--changed`, `--staged`, `--base`) wait for simpfs's `.git()` step.
- 🟥 **Engines:** ✅ `glob` and `matches` (regex), both local. There is no decision engine to write: one `Judgy` client is built from `decision`, and its `log` hook feeds the call and token counter.
- ✅ **Select:** a list of selectors with ids, globs first (`from`), optional fuzzy `is` with its own prompt file. The `is` questions go through `judgy.tag`: one call per source, one question per selector, kept at judgy's `yes` (0.7). Targets files or folders; a `dir` Test judges the folder's outline (immediate children and their line counts). A source is kept when any selector keeps it. A `file` Test judges text files only until images get their own question. The selector types sit in `select/types.ts` until the loader step owns the schema.
- 🟥 **Assert:** line or file units, scored against warn/fail thresholds, each finding with its line and quote. `matches` runs first, locally, and blanks the lines it does not hit. Line units go through `judgy.cite`, with `expect` as the statement and `warn` as its `confidence`: each `contradicts` citation is a finding, a fail from `fail` up. File units ask every `expect` about the file in one chain call and score `1 - probability`. Files and asserts run in parallel; `cite` already runs its lines in parallel.
- 🟥 **Gate:** combines assert outcomes into the Test's result.
- 🟥 **Runner and CLI:** `run`, `validate`, `list`, `init`, and a `select` dry run that lists what each selector keeps and why. Quiet by default, with `--verbose` and `--report` (calls, tokens and duration, as judgy logs them). A `JudgyError` ends the run as an error, never as a pass.
- 🟥 **Eval:** run each Test on its eval folders.
- 🟥 **Compile:** the prompt that turns TEST.md into test.yaml, following the Jev guidelines (#118).
- 🟥 **Ignore comments:** `ignore-agentests-<test-id>` turns a Test off for that file.
- 🟥 **Count checks:** lines, words, chars or mentions against bounds (#108).
- 🟥 **Outdated flag:** a test.yaml older than its TEST.md is flagged.
- 🟥 **Deprecation watcher:** checks whether each `assumes` still holds.
- 🟥 **Import:** draft Tests from `AGENTS.md` or `CLAUDE.md` (#126).
- 🟥 **Harness plugins:** OpenCode, Pi, Codex, Claude Code (#127).
