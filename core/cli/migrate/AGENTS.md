# agentests migrate

Print a prompt for an agent to convert v1 tests to v2.

```sh
agentests migrate
agentests migrate refunds
```

Omit the ID to cover all v1 tests.
Supply an ID to migrate one test.
The command prints the prompt without calling a model or changing files.

## What the prompt asks the agent to do

- Preserve the condition each test detects.
- Translate selectors, assertions and thresholds into v2 syntax.
- Explain which cases become `clear`, `warn` or `flag`.
- Leave ambiguous conversions for human review.

For example, a v1 test might reject emails that promise a refund.
The v2 assertion can flag that promise.
The team decides whether the flag should block sending the email.

Review the changes and [validate](../validate/AGENTS.md) the converted tests.
