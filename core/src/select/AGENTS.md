# Select sources

Start with sources matching the test's [target](../load/metadata/AGENTS.md) and [scope](../../cli/AGENTS.md#scope).
By default, include changed sources and mark every ancestor through the project root.
Directory assertions inspect the entire selected tree.
Omitting `select` keeps every eligible source.

Require a unique selector ID within the test and at least one condition.
A selector matches when all its conditions hold.
Check conditions in order and stop at the first miss.

1. `from` requires a match for any supplied glob.
2. `ignore` rejects a match for any supplied glob.
3. `matches` checks text files using [count regex syntax](../assert/count/AGENTS.md).
4. `is` asks the model about the entire source, regardless of chunking.

Accept one glob or a list, relative to the project root.
Only `is` requires a model. Batch eligible questions into one request per source.
Select at 0.7 or above, regardless of assertion thresholds.
Selection has no warning state.
Keep a source once if any selector matches.

```yaml
select:
  - id: content
    from: 'content/**'
    ignore: ['content/drafts/**']
  - id: emails
    from: 'emails/**/*.md'
    matches: '/^subject:/'
    is: An email sent to customers.
  - id: contracts
    is: A legally binding agreement between two parties.
```
