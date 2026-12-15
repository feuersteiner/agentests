# Gate

Optional. Combines assertion outcomes into one test outcome per source.
Always evaluated after assertions.
No model calls. No additional thresholds.

A gate determines whether a source is flagged.
The consumer decides what that flag means.

Without a gate, any flagged assertion flags the test.
With no flags, any warning produces a warning.
Otherwise, the test is clear.

## Operators

- any: at least one condition must hold
- all: every condition must hold
- atLeast: a minimum number of conditions must hold
- of: the conditions evaluated by atLeast

A condition is an assertion id or another operator.
Operators can be nested to any depth.
Only assertions referenced by the gate affect its outcome.
All assertion findings remain available regardless of the gate.

## Outcomes

- flag: the condition is satisfied
- warn: the condition could be satisfied if warnings became flags
- clear: the condition cannot be satisfied even if warnings became flags

## Execution errors

Execution status is `complete` or `incomplete`. Only a completed gate has an outcome.
An incomplete referenced assertion makes the gate incomplete.
Never infer an outcome from an execution error.
Preserve every completed finding.

## Validation

- Exactly one root operator per gate.
- Every referenced assertion id must exist in the test.
- Every condition list must be nonempty.
- Duplicate assertion ids within the same list are invalid.
- atLeast requires of.
- of requires atLeast.
- atLeast must be a positive integer no greater than the list length.

## Findings

Findings must explain which conditions determined the outcome.
Include referenced assertion ids and their individual outcomes.

## Examples

Reference only. Mutually exclusive alternatives are shown together.

### ANY

Flag if any assertion flags.

```yaml
gate:
  any:
    - suspicious-sender
    - requests-money
    - creates-urgency
```

### ALL

Flag if every assertion flags.

```yaml
gate:
  all:
    - suspicious-sender
    - requests-money
    - creates-urgency
```

### AT LEAST

Flag if at least two of the three assertions flag.

```yaml
gate:
  atLeast: 2
  of:
    - suspicious-sender
    - requests-money
    - creates-urgency
```

### NESTED ANY

Flag if the email contains a malicious link,
or if a suspicious sender requests money.

```yaml
gate:
  any:
    - malicious-link
    - all:
        - suspicious-sender
        - requests-money
```

### NESTED ALL

Flag if a suspicious sender either requests money
or creates urgency.

```yaml
gate:
  all:
    - suspicious-sender
    - any:
        - requests-money
        - creates-urgency
```

### NESTED AT LEAST

Flag if a suspicious sender exhibits at least two
additional suspicious behaviors.

```yaml
gate:
  all:
    - suspicious-sender
    - atLeast: 2
      of:
        - requests-money
        - creates-urgency
        - requests-credentials
        - impersonates-authority
```

### COMPLEX

Flag if the email contains a malicious link,
requests both credentials and money,
or satisfies at least two suspicious conditions.

```yaml
gate:
  any:
    - malicious-link
    - all:
        - requests-credentials
        - requests-money
    - atLeast: 2
      of:
        - suspicious-sender
        - creates-urgency
        - impersonates-authority
        - all:
            - unexpected-attachment
            - requests-download
```

## Example evaluation of an atLeast: 2 gate

```text
suspicious-sender: flag
requests-money: warn
creates-urgency: clear

Outcome: warn
Required: 2
Flagged: 1
Warnings: 1
Clear: 1
```

One additional flag would satisfy the gate.
