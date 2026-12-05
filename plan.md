# V2 plan (issue #133)

Built from scratch, one additive step at a time. v1 does not exist: test.yaml is `version: 2`, and a `version: 1` file is rejected with a pointer to `agentests@1`. The old code on `main` is reference only. Small diffs, one concern each. No unit tests: only top-level CLI fixture tests, from the CLI step on.

✅ done · 🟥 not done yet

- 🟥 **Skeleton and loader:** the package, the config schema (`ignore`, `decision` with judgy providers) and the full v2 test.yaml schema, read in this order: `id`, `version` (optional, latest by default), `title`, `target` (`file` or `dir`), `assumes`, `thresholds`, `select` (`{ id, from, matches?, is? }`), `assert` (`{ id, expect, error, matches?, each?, assumes? }`), `gate` (always last).
- 🟥 **Sources and scope:** files, folders, ignore globs.
- 🟥 **Engines:** `glob`, `matches` (regex), and judgy asking all questions about one text in one call, with a call and token counter.
- 🟥 **Select:** a list of selectors with ids, globs first (`from`), optional fuzzy `is` with its own prompt file. Targets files or folders; a `dir` Test judges the folder's outline (immediate children and their line counts). A source is kept when any selector keeps it.
- 🟥 **Assert:** line or file units, scored against warn/fail thresholds, each finding with its line and quote. Runs in parallel.
- 🟥 **Gate:** combines assert outcomes into the Test's result.
- 🟥 **Runner and CLI:** `run`, `validate`, `list`, `init`, and a `select` dry run that lists what each selector keeps and why. Quiet by default, with `--verbose` and `--report`.
- 🟥 **Eval:** run each Test on its eval folders.
- 🟥 **Compile:** the prompt that turns TEST.md into test.yaml, following the Jev guidelines (#118).
- 🟥 **Ignore comments:** `ignore-agentests-<test-id>` turns a Test off for that file.
- 🟥 **Count checks:** lines, words, chars or mentions against bounds (#108).
- 🟥 **Outdated flag:** a test.yaml older than its TEST.md is flagged.
- 🟥 **Deprecation watcher:** checks whether each `assumes` still holds.
- 🟥 **Import:** draft Tests from `AGENTS.md` or `CLAUDE.md` (#126).
- 🟥 **Harness plugins:** OpenCode, Pi, Codex, Claude Code (#127).
