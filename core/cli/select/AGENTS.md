# agentests select

Preview which sources each test would evaluate.
Name one test by ID or omit the ID for all tests.

```sh
agentests select
agentests select refunds --staged
agentests select refunds --all --verbose
```

The command uses the same [scope](../AGENTS.md#scope) and [selectors](../../src/select/AGENTS.md) as `run`.
It skips assertions and gates.

## How selection works

The test's target determines which sources qualify.
Without selectors, every qualifying source in scope is selected.
Each selector checks `from`, `ignore`, `matches`, then `is`.
Every condition in a selector must hold.
One matching selector is enough.

Only `is` calls a model.
It evaluates the whole source and matches at 0.7 or above.

## Output

Each selected source appears once per test with its matching selector IDs.
Use `--verbose` to see why other sources were excluded.
