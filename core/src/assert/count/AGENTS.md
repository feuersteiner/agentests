# Count text

Requires target: text. No model.
Counts the whole text file once, regardless of chunk.

## check accepts

- lines: number of lines
- words: number of words
- chars: number of characters
- /regex/: number of non-overlapping matches

Unknown directives are invalid.
Regex follows ECMAScript syntax, global, Unicode and case-sensitive.
Invalid regexes and zero-width matches are rejected.

## clear and flag accept nonnegative integers

- min: inclusive minimum
- max: inclusive maximum
- exact: exact count, mutually exclusive with min and max

At least one bound is required per block.
min must not exceed max.
At least one of clear and flag is required.
With both, unmatched counts warn. Overlapping ranges are invalid.
With one, the opposite outcome is implicit.

## Findings

Findings must report the actual count and expected bounds.
Regex findings must also list every match with its line number.
Report all findings, even when a message is supplied.

## Assertions

```yaml
assert:
  - id: long-readme
    description: The README is too long.
    message: Move some detail to the docs.
    check: lines
    clear: { max: 199 }
    flag: { min: 300 }

  - id: too-many-simply
    description: The page overuses "simply".
    check: '/\b[Ss]imply\b/'
    clear: { max: 3 }
    flag: { min: 6 }

  - id: no-todos
    description: The file contains unfinished work.
    check: '/\bTODO\b/'
    clear: { exact: 0 }
```

## Example output for long-readme

```text
Actual: 342 lines
Clear: at most 199
Flag: at least 300
Message: Move some detail to the docs.
```

## Example output for no-todos

```text
Actual: 2 matches
Clear: exactly 0
12: TODO: Update the documentation.
47: TODO: Remove this workaround.
```
