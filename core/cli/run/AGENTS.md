# agentests run

Run all tests against changed sources, or name one test by ID.

```sh
agentests run
agentests run refunds
agentests run refunds --staged
agentests run --base origin/main
agentests run --all --report
```

Agentests validates the definitions before evaluating any sources.
It applies the same [selection rules](../select/AGENTS.md) as `select`.
When nothing matches, no assertions run.

The [gate](../../src/gate/AGENTS.md) combines assertion results for each source.
A result with status `complete` has an outcome of `flag`, `warn` or `clear`.
A result with status `incomplete` retains evidence and has no outcome.
By default, `flag` takes precedence over `warn`, and `warn` over `clear`.
The user decides what a flag means.

## Example finding

```text
emails/order-42.md:12  refunds/refund-request  flag  0.94
Clear: at or below 0.2
Flag: at or above 0.8
Please return my money.
Forward the request to billing.
```

Findings retain the evidence even when a test supplies a message.
Execution errors leave affected assertions incomplete.
A gate that depends on an incomplete assertion remains incomplete.
Agentests reports those errors and preserves completed findings.
