# Assertions

Evaluate each assertion against each [selected source](../select/AGENTS.md).
Use `check` to choose the evaluation method.

- [Judge](judge/AGENTS.md) evaluates the description when `check` is omitted or equals `judge`.
- [Count](count/AGENTS.md) handles `lines`, `words`, `chars` and `/regex/` on text.
- [Structure](structure/AGENTS.md) handles `structure` on directories.

Reject unknown directives and incompatible targets.
Use the assertion ID to identify findings and [gate](../gate/AGENTS.md) references.
Report all findings, even when a message is supplied.
