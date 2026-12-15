# Check directory structure

Requires target: directory. No model.
Inspects the entire selected directory tree.
Globs are relative to the selected directory.
A trailing slash denotes a directory.

- includes: every glob matches at least one entry
- excludes: no glob matches any entry
- only: exact list of immediate children, regardless of order

Exactly one of clear or flag is required.
All supplied conditions must hold.
The opposite outcome is implicit. No warning state.

## Findings

Findings must list every missing requirement and every
matching or unexpected entry, with its relative path.
Report all findings, even when a message is supplied.

## Assertions

```yaml
assert:
  - id: package-structure
    description: The package lacks a README or TypeScript sources, or contains logs.
    check: structure
    message: Restore the required files and remove logs.
    clear:
      includes: [README.md, 'src/**/*.ts']
      excludes: ['**/*.log']

  - id: unexpected-entries
    description: The package has missing or extra top-level entries.
    check: structure
    clear:
      only: [README.md, package.json, src/]

  - id: build-output
    description: The package contains build output.
    check: structure
    flag:
      includes: [dist/]
```

## Example output for package-structure

```text
Missing: README.md
No matches: src/**/*.ts
Excluded: logs/debug.log
Excluded: src/build.log
```

## Example output for unexpected-entries

```text
Missing: package.json
Unexpected: dist/
Unexpected: notes.txt
```
