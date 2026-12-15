# agentests list

Find a test's ID before running it.

```sh
agentests list
```

The command lists tests in `.agents/tests/` without calling a model.
Each entry shows the ID, title, target, assertion count and model requirement.
Both selectors and assertions can require a model.

## Example

```text
refunds   Refund requests   text        1 assertion    model required
reports   Monthly reports   directory   2 assertions   local only
```

Use the ID from the first column with [select](../select/AGENTS.md) or [run](../run/AGENTS.md).
