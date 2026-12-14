# Judge a description

Omit check to evaluate the description directly.
description is required, formulated as a rule or question.
assumes and message are optional.
Each threshold overrides its test default.
Examples are optional but strongly encouraged.
Clear at or below clear, flag at or above flag, warn in between.

Explicit `check: judge` has the same effect as omitting `check`.

## When chunking is enabled

- Evaluate each chunk independently.
- The highest score determines the assertion's outcome.
- Report every flagged and warning chunk.
- Preserve original line numbers, offsets and quotes.

## Findings

Findings must report the score and effective thresholds.
Include supporting quotes and line numbers whenever available.
Never fabricate evidence.
Report all findings, even when a message is supplied.

## Execution errors

Refused questions, unsupported inputs, missing scores and
exhausted retries are execution errors.
Never infer an outcome from an execution error.
Preserve completed findings and continue independent evaluations.
Report the affected source, assertion, chunk and reason.
A partially evaluated assertion remains incomplete.

## Assertion

```yaml
assert:
  - id: refund-request
    description: The customer requests a refund.
    assumes: The company offers refunds.
    message: Forward the request to billing.
    flag:
      threshold: 0.8
      examples:
        - Please return my money.
    clear:
      threshold: 0.2
      examples:
        - When will my order arrive?
```

## Example output for refund-request

```text
Outcome: flag
Score: 0.94
Clear: at or below 0.2
Flag: at or above 0.8
12: [0.94] Please return my money.
17: [0.65] Can I get my payment back?
Message: Forward the request to billing.
```
