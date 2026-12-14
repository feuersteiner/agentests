# agentests validate

Check the configuration and test definitions without running tests.

```sh
agentests validate
agentests validate refunds
```

Omit the ID to check every test.
Validation requires no credentials or model calls.

## What gets checked

- Required fields, unknown fields and incompatible options.
- Selector IDs, glob patterns and regular expressions.
- Assertion types, count bounds and effective thresholds.
- Gate operators and references to existing assertion IDs.

Report every problem with the file, location and reason.

```text
.agents/tests/refunds/test.yaml:7  thresholds.clear must be below thresholds.flag
```
