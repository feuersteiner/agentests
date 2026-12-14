# agentests build

Print a prompt for an agent to write or update a test.
This command replaces `compile`.

```sh
agentests build
agentests build refunds
```

Without an ID, the prompt guides the agent through creating a new test.
With an ID, the prompt targets that test.
It includes the current syntax, examples and any existing `TEST.md` and `test.yaml`.

The command prints the prompt without calling a model or changing files.
Give the prompt to an agent with the rule to check.

## Example rule

Flag incoming emails when the customer requests a refund.
Exclude questions about delivery dates.

Review the resulting test and [validate](../validate/AGENTS.md) it before running it.
