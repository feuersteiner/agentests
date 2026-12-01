# models fixture agent guide

A fixture repository, not a test suite: real Tests with evals in `.agents/tests/` that measure how accurately the configured models judge, using `agentests.config.yaml` (OpenAI, `gpt-6-luna` as the decision model that judges every assertion's `description`, key in `OPENAI_API_KEY`).

- Each Test id starts with its set's prefix: `decide-` (how the decision model reads a statement), `reason-` (multi-step judgments, written for the removed reasoning model and now judged by the decision model), or `flow-` (`select.decide` and escalation from grep to the model).
- Every assertion here sets `each: file`: the evals were proved on whole files, and `each: line`, the default, would change what they judge and multiply their model calls. Give a new assertion `each: file` too unless its evals are proved line by line.
- `eval` and `run` here call paid models; only the owner runs them, through the root `bun run test:models`, which builds, then runs `eval` here on Node with the repository root `.env`.
- `validate` and `list` call no model and are safe: `node ../../dist/cli/index.js validate` from this folder.
- Everything under `.agents/` is sample data with deliberate violations: `bun test`, ESLint, Prettier, and `tsc` skip it. Keep every sample file inside `.agents/`; add no file next to this guide.
- Eval files named like an entry of `core/.gitignore` (`dist`, `out`, `logs`, `.env`) are not committed; pick other names.
