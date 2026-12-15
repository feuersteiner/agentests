# Agentests commands

- [init](init/AGENTS.md) sets up a project.
- [list](list/AGENTS.md) shows the available tests.
- [run](run/AGENTS.md) evaluates tests and reports findings.
- [select](select/AGENTS.md) shows which sources each test would check and why.
- [validate](validate/AGENTS.md) finds mistakes in the configuration and test definitions.
- [build](build/AGENTS.md), formerly `compile`, prints a prompt for writing a test.
- [migrate](migrate/AGENTS.md) prints a prompt for converting v1 tests to v2.

## Configuration

`agentests.config.yaml` holds the default model definition.

```yaml
model:
  provider: luna
```

A test can override the default with its own [model definition](../src/load/metadata/AGENTS.md).
Keep credentials in environment variables.
Local checks work without a model.

## Scope

`run` and `select` accept one scope at a time.

- `--changed` compares the working tree with HEAD. This is the default.
- `--staged` reads staged changes, including the exact content staged for commit.
- `--base <ref>` compares the working tree directly with the named commit.
- `--all` considers every eligible source.

`--changed` and `--base` include untracked files unless Git ignores them.
Changes mark every parent directory up to the project root.

## Output

Use `--help` for command usage and `--version` for the installed version.
Use `--verbose` for execution details.
Use `--report` for JSON output, including model calls, token usage and duration.
