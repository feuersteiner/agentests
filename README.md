# agentests

Linting for intelligence.

Decisions travel slowly. Agents write fast. The work ships before the decision reaches it, and a
linter cannot read tone, meaning, or intent.

[![npm](https://img.shields.io/npm/v/agentests?logo=npm)](https://www.npmjs.com/package/agentests)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/kESK4bgEPW)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

agentests shows where a decision has not reached the work. Write it once, in plain language. Your
coding agent compiles it into narrow yes-or-no questions and proves them on your own evals. A
pre-commit hook then checks every commit and names each file that breaks it. The MVP is
feature-complete; the [roadmap](https://github.com/feuersteiner/agentests/issues/1) lists what
comes next.

## See it in 60 seconds

https://github.com/user-attachments/assets/b7f71b93-9cb0-4d5e-9825-edc523b0ebdb

One brand decision, from the meeting to a blocked commit: written down once, compiled into three
clear questions, proved on six evals. The film's [SvelteKit app](demo-video) is in this repository.

## Get started

### 1. Install

In a Git repository, with Node 22 or later:

```sh
npm install --save-dev agentests
npx agentests init
```

`init` writes `agentests.config.yaml`, the `.agents/tests/` folder and a pre-commit hook. It never
overwrites: when a file exists, it prints what to add. Set the API key it names, `OPENAI_API_KEY`
by default, in the environment or in `.env`, and keep `.env` out of Git.

### 2. Write the rule

Marketing decided: **No hype. No guarantees. Never blame the customer.** Write it down once as a
**Test**, a folder in `.agents/tests/` whose `TEST.md` states the rule in plain language, here
`.agents/tests/brand-voice/TEST.md`:

```markdown
# Brand voice

Customer-facing copy under `content/` and `emails/` says what the product does in plain words.
It promises no result and never blames the reader for a problem.

Exceptions: refund and legal terms.
```

Prefer to say it in chat? `npx agentests compile` without an id prints the prompt for your agent to
name the Test and write this file.

### 3. Compile it and prove it

Ask your coding agent to run `npx agentests compile brand-voice` and follow the prompt. `compile`
calls no model: it prints a prompt, and your agent does the work. One fuzzy rule becomes three
clear questions in `test.yaml`, the part that runs. Here each assertion's `description` is the
question the model judges, behind a local text check, its `grep`:

```yaml
version: 1
id: brand-voice
title: Brand voice
description: Customer-facing copy has no hype, promises no result, and never blames the reader.
select:
  glob: ['content/**/*.md', 'emails/**/*.md']
assert:
  - id: no-hype
    description: The text makes no superlative claim about the product.
    error: Say what it does in plain words.
    grep: '[Rr]evolutionary|[Ww]orld-class|[Gg]ame-chang|[Cc]utting-edge|[Bb]est-in-class'
  - id: no-guarantees
    description: The text makes no promise of a result.
    error: Describe the typical result, or link the terms.
    grep: '[Gg]uarantee|100%|[Rr]isk-free'
  - id: no-blame
    description: The text does not say the reader made a mistake.
    error: Say what happened and what to do next.
    grep: '[Yy]ou (entered|failed|forgot)|[Yy]our (mistake|error|fault)'
```

Your agent also writes evals: tiny repositories, each with files at their real paths and the
outcome it expects, `fail` when the Test fails, by default on a failing assertion, `pass` when it
does not, `skip` when nothing is selected. The near misses carry the proof:

```text
.agents/tests/brand-voice/evals/
  guaranteed-result/
    eval.yaml            expect: fail
    content/pricing.md   Guaranteed to double your conversions in 30 days.
  refund-terms/
    eval.yaml            expect: pass
    content/pricing.md   30-day money-back guarantee. See the terms.
```

Both say "guarantee". Only one promises a result. `hype-headline` and `plain-headline` split the
same way, `blames-reader` must fail, and `changelog-is-not-copy` must be skipped: a changelog is
not customer copy. The agent runs `validate` and `eval` until every eval matches, then reports what
`test.yaml` cannot express. Review the Test like code, then run `npx agentests eval brand-voice`
yourself. It prints each eval that does not match, none here, and a total:

```text
6 of 6 eval(s) match.
```

With `--verbose`, it first prints its progress, and among those lines one result per eval:

```text
Eval blames-reader
✓ Expected fail, got fail
Eval changelog-is-not-copy
✓ Expected skip, got skip
Eval guaranteed-result
✓ Expected fail, got fail
Eval hype-headline
✓ Expected fail, got fail
Eval plain-headline
✓ Expected pass, got pass
Eval refund-terms
✓ Expected pass, got pass
6 of 6 eval(s) match.
```

### 4. Commit

An agent drafts a launch email, `emails/launch.md`, whose third line reads `Guaranteed to double
your conversions in 30 days.` On commit, the hook runs `npx agentests run --staged`, prints the
finding with the line and its quote, and exits 1. The commit stops:

```text
emails/launch.md:3  brand-voice/no-guarantees  Describe the typical result, or link the terms.  "Guaranteed to double your conversions in 30 days."
```

Replace the line with `Most teams see results within a month.` and the commit goes through. The
decision now reaches every commit. `npx agentests run` checks the whole repository.

## Why?

- **Engineered, not vibes.** "Is this on brand?" cannot be grepped and is too broad to ask a model
  reliably. agentests has your agent split it into narrow yes-or-no questions, with local text
  checks first. The text checks, the order of stages and the exit codes are deterministic.
- **Fewer tokens, faster runs.** `glob`, `grep` and `count` run locally and cost nothing, so a model
  sees only the lines, or whole files, they could not clear, one small question per call.
- **Proved on your own evals.** A compiled Test comes with its own cases and the outcome each must
  get. `eval` shows whether it holds before it blocks a single commit, and again when you change
  models.
- **You own it.** Rules and evals are plain files in your repository, reviewed like code and
  compiled by any coding agent that runs shell commands. Change the model or provider in the
  config, then re-prove with one command.

## Documentation

Until the documentation site ships, `npx agentests --help` and the compile prompt carry the detail.
Run each command as `npx agentests <command>`; an `[id]` names one Test, without it every Test.

- `init`: writes the config, `.agents/tests/` and the hook, never overwriting. Pick the provider
  with `--decision openai|jev`.
- `compile [id]`: prints the prompt for your agent to write `TEST.md`, `test.yaml` and the evals.
- `validate [id]`: checks the config, each `test.yaml` and each `eval.yaml`. Needs no key.
- `list`: prints each Test's id and title.
- `eval [id]`: runs each eval folder as its own repository and reports whether it matches.
- `run [id]`: checks the whole repository, or only `--changed`, `--staged`, or `--base <ref>` files.

Every `test.yaml` starts with `version: 1`, its format. A `test.yaml` with a newer `version` was
written for a newer agentests: `validate`, `run` and `eval` stop on it with exit code `2` and
`version: 2 is newer than this package supports (1); upgrade agentests`, and `list` marks the Test
invalid.

With `--report`, `run` and `eval` end with one more line, after everything else, such as
`Report: 2 model call(s), 824 input token(s), 2 output token(s).`: the model calls the command made
and the input and output tokens the provider reported for them, `not reported` when a call came
back without that count. It changes neither the exit code nor anything printed before it, and is
left out when the command stops with an error. It shows no spend: the config holds no prices and
the providers do not return a cost.

By default, `run` and `eval` print only their results, below, in the same order from run to run,
so an agent or a hook reads the outcome alone; errors go to stderr. With `--verbose`, they first
print their progress, on stdout, as it happens: how many sources are in scope, each source selected
and each file ignored, by path, each failure and warning as its source finishes, how many sources
failed, the gate's count, and, for `eval`, a `✓` or `✗` line per eval. The flag changes neither
the results, the exit code nor the model calls.

A finding prints as `<path>  <test>/<assertion>  <error>`, and a warning as
`<path>  <test>/<assertion>  Warning: <error>`. An assertion judged line by line, the default,
prints once for each line that fails or warns, as `<path>:<line>  <test>/<assertion>  <error>`
followed by the line quoted: trimmed, cut to 120 chars, counted as `count` counts them, and to 480
code points, so marks that add no char cannot make it long, with `…` as the last, and written as a
JSON string with control characters escaped, so a finding always stays on
one line. As with a count, a code point assigned in a Unicode version newer than the runtime knows
can count differently, so the cut can fall elsewhere. A `count` adds each bound it broke after the
error, with what it counted, such as `412 lines, max 200`, and joins several with `; `, in the
order `lines`, `words`, `chars`, `mentions`, such as `412 lines, max 200; 9000 words, max 5000`.
`eval`
prints each eval that does not match or has warnings, ending the line with `, <n> warning(s)`,
one per file and assertion. Exit codes: `0` clean or only warnings, `1` a
failing Test or an eval mismatch, `2` a setup error such as a missing key, no Tests, or an
invalid file.

For an assertion without a `count`, the model scores how likely a line, or a whole file with
`each: file`, satisfies its `description`; one minus that score is the failure score. A failure
score at or above `fail` fails the assertion, at or above `warn` and below `fail` warns, and below
`warn` clears: a warning is for
a fuzzy case. The comparison is exact to nine decimals. Without a gate, one failing assertion fails the Test and the run; a warning
alone fails neither, and an eval whose only findings are warnings gets `pass`. A `test.yaml` may set
either threshold, from 0 to 1, with `warn` at most `fail`; each one left out takes its default,
shown here:

```yaml
thresholds:
  warn: 0.25
  fail: 0.75
```

A `test.yaml` may also set a `gate`, which decides when the Test fails from its assertions. It is
judged on each source on its own, and the Test fails when it holds for at least one source. The gate
is a list, and one true item is enough; the keys inside one item must all be true. `fail` names an
assertion that fails, and `warn` one that warns or fails; a list of ids means all of them. `count`
says how many assertions fail, at least, and how many warn or fail, at least. `and` and `or` take a
list of items, for the nested cases. Every id must be an assertion of the Test. Here a source fails
`no-spam` when `subject-baits` and `sender-looks-forged` both warn or fail, when
`sender-looks-forged` and `asks-for-money` both fail, or when at least three assertions fail and at
least two warn or fail:

```yaml
gate:
  - warn: [subject-baits, sender-looks-forged]
  - fail: [sender-looks-forged, asks-for-money]
  - count: { fail: 3, warn: 2 }
```

Here `subject-baits` fails, and one of the two others warns:

```yaml
gate:
  - fail: subject-baits
    or:
      - warn: sender-looks-forged
      - warn: asks-for-money
```

On a source the gate passes, a failing assertion prints as a warning; on a source it fails with
warnings alone, they print as failures. So a finding prints without `Warning: ` only where the Test
fails, and an eval gets `fail` only where a source meets the gate.

A `test.yaml` may also state what it `assumes`, for the whole Test and for any assertion: what must
stay true for the Test to be viable. Each is text that must not be blank. `run` and `eval` do not
read it, and nothing judges it yet:

```yaml
id: brand-voice
title: Brand voice
assumes: The company publishes customer-facing copy from this repository.
assert:
  - id: no-guarantees
    description: The text makes no promise of a result.
    error: Describe the typical result, or link the terms.
    assumes: Legal forbids result guarantees in marketing copy.
```

Each assertion judges line by line or the whole file, set with `each`. The default, `line`, judges
each line that is not blank on its own, without the lines around it: the `grep` runs on each line,
and only the lines it matches go to the model, one call each. `each: file` sends the whole file
instead, in one call. A file fails an assertion when one of its lines fails, warns when one warns,
and gets one finding either way, which names each line that fails or warns, with its number and its
text; a gate counts the finding once. `select` always sees the whole file. Model calls for one file and
one assertion:

| `each`          | With a `grep`                                   | Without a `grep`               |
| --------------- | ----------------------------------------------- | ------------------------------ |
| `line`, default | One per line the `grep` matches                 | One per line that is not blank |
| `file`          | One when the `grep` matches anywhere, else none | One                            |

So a 400-line file with two matching lines costs two short calls line by line, and one long call
as a whole file. Without a `grep`, line by line costs a call for every line, so pair it with a
`grep`. Blank lines are skipped and an empty file passes. With `each: line`, `^` and `$` in a
`grep` match at each line, and a pattern cannot span two lines. Choose `file` when the question
needs more than one line: a function and its doc comment, the first line of a file, or something
the file must contain:

```yaml
assert:
  - id: no-guarantees
    description: The text makes no promise of a result.
    error: Describe the typical result, or link the terms.
  - id: doc-matches-code
    description: Every function with a doc comment does what that comment states.
    error: Update the comment or the code.
    each: file
```

An assertion can `count` instead of asking the model, for rules about size and wording: `lines`,
`words`, `chars` and `mentions`, each with `min`, `max` or `exactly`, each bound a whole number
from 0 to 9007199254740991. Every unit given must keep its bounds. A line, or the whole file with
`each: file`, that breaks one fails the assertion, whatever the thresholds, with no model call; the
`description` is for the reader. `mentions` counts the matches of a `word` or of a `pattern`, each
one text or a list. An assertion with a `count` takes no `grep`, and `count.lines` needs
`each: file`. It counts by these rules, which read no locale and no runtime segmentation:

- A line ends at `\n`, `\r\n` or a lone `\r`, and a final line ending adds no line.
- A word character is a letter, a mark, a decimal digit or connector punctuation such as `_`
  (Unicode categories `L`, `M`, `Nd` and `Pc`), of any script; a number that is not a decimal digit,
  such as `½`, `²` or `Ⅻ`, is not one.
- A word is a run of word characters, joined across one apostrophe (`'` or `’`) between two word
  characters or one `.` or `,` between two decimal digits; any other code point ends it, a colon or
  a hyphen included, and a run in a script written without spaces is one word.
- A char is a code point, except that these add none: a line ending (`\n` or `\r`), a mark (category
  `M`, such as an accent or a variation selector), an emoji skin-tone modifier (U+1F3FB to U+1F3FF),
  a tag character (U+E0001 to U+E007F), the byte order mark (U+FEFF), a zero-width joiner (U+200D),
  the code point right after a zero-width joiner when a char comes before the joiner on its line,
  and a regional indicator (U+1F1E6 to U+1F1FF) right after a regional indicator that began a char,
  the two making one char (a flag).
- A `word` matches where its code points, case-folded, equal the text's, with no word character
  right before or after it, its spaces and other code points as written; matches never overlap, each
  found from the left after the one before.
- To case-fold a code point, map it to upper case, then that to lower case, with JavaScript's
  locale-free `toUpperCase` and `toLowerCase`, a step that would give more than one code point
  leaving it as it was; `İ` and `ı` fold only to themselves. So `É` matches `é`, `Σ` matches `σ` and
  `ς`, `I` matches `i`, `ß` does not match `ss`, and `İ` and `ı` match only themselves.
- A `pattern` is a regular expression in the dialect of `grep`, case-sensitive, matched as written.
- Each item of a list is counted on its own and the counts are added, so text two items both match
  counts once for each.

Categories and case mappings come from the runtime's Unicode tables, so a code point assigned in a
Unicode version newer than the runtime knows can count differently, and a char is not always what a
reader sees as one, as in decomposed Hangul or an Indic conjunct.

This covers Vale's `existence` (`max: 0`), `occurrence` (`min` and `max`), `repetition` (a
backreference pattern such as `'\b(\w+)\s+\1\b'` with `max: 0`) and `conditional` (a `select`
that keeps the files holding the first thing, then `mentions` of the second with `min: 1` and
`each: file`):

```yaml
assert:
  - id: readme-length
    description: The README stays between 20 and 200 lines.
    error: Keep the README between 20 and 200 lines; move detail into docs/.
    each: file
    count:
      lines: { min: 20, max: 200 }
  - id: readme-line-width
    description: No README line is longer than 120 characters.
    error: Wrap the line at 120 characters.
    count:
      chars: { max: 120 }
  - id: few-todos
    description: A file holds at most three TODO markers.
    error: Resolve or ticket the TODOs; at most three per file.
    each: file
    count:
      mentions: { word: TODO, max: 3 }
```

A `select` picks the files a Test inspects: a file passes `glob` on its path, then `grep`, `count`
and `decide` on its content, and a list inside `glob`, `grep` or `decide` means any of its items.
When the places a rule covers need different filters, `select` can be a list of selectors instead,
each with its own `id` and filters. A file is inspected when at least one selector selects it, and
once however many do. Each `id` is lowercase kebab-case and unique among the Test's selectors;
nothing reads it yet. The single map, as in the example above, keeps working:

```yaml
select:
  - id: content
    glob: 'content/**/*.md'
  - id: emails
    glob: 'emails/**/*.md'
```

`glob`, `grep` and `count` of every selector run first, so a selector without `decide` that keeps a
file spares every `decide`. The `decide` of the other selectors then runs in list order until one
keeps the file, and a `decide` several selectors share is asked once. Each criterion of a `decide`
is its own model call, so a `decide` written as a list of three questions costs three. A file costs
at most one model call per criterion of each distinct `decide` among the selectors whose `glob`,
`grep` and `count` it passes.

A file turns one Test off for itself, ESLint style, when it holds `ignore-agentests-` followed by
that Test's id, as in `// ignore-agentests-brand-voice` or `<!-- ignore-agentests-brand-voice -->`.
agentests reads no language, so the text counts wherever it stands, in a comment or not, but only
whole and in lowercase: `ignore-agentests-brand` does not turn off a Test `brand-voice`, and
`ignore-agentests-brand-voice` does not turn off a Test `brand`. It covers the whole file, never a
line, and that one Test, which then neither selects the file nor asks the model about it; every
other Test judges the file as before. A directory is never turned off, so a folder holding the file
is still inspected wherever the Test's `select` keeps folders, as with no `select` or a `glob` such
as `src/**`. Where the Test's `select` would keep the file or ask a `decide` about it, `run` and
`eval` print `<path> has been ignored by ignore-agentests-<id>` with `--verbose`. An eval gets
`skip` only when nothing at all is selected: an eval whose only file is turned off gets `skip` when
the file sits at the eval's root or the `select` keeps none of its folders, and is judged on those
folders otherwise.

`agentests.config.yaml` names the `decision` model, which judges the `description` of each
assertion without a `count` and a `select` `decide`, by `api`, `url`, `model` and `apiKeyEnv`, the variable that holds the key,
never the key itself. It also sets the `ignore` globs. A model score of 0.5 or more selects a source
for a `select` `decide`. Providers: OpenAI (`OPENAI_API_KEY`) or Jev by typesafe.ai
(`TYPESAFE_AI_API_KEY`). The CLI loads `.env` without overriding variables already set; `run` and
`eval` need the key the config names.

### Library

```ts
import { Agentests, loadConfig } from 'agentests';

const results = await new Agentests(loadConfig(), process.env).run({ kind: 'staged' });
```

A third argument, `(usage) => void`, receives each model call's `inputTokens` and `outputTokens`
once the call answers, each `undefined` when the provider does not report it; it is how `--report`
counts. A fourth, `(line) => void`, receives each progress line as it happens; it is how
`--verbose` prints them. Without it, the library prints nothing.

Each result is a Test, whether it failed, and its findings, each with its `outcome`, `fail` or
`warn`, as the gate settles it, its `lines`, each with its `line` number, its `quote` as the file
holds it, and its own `outcome`, and a `count`'s `detail`; the types are under `agentests/types`. The library never reads
`.env` or `process.env` itself: pass the environment in.

## Repository structure

- [`core`](core): the npm package, with the [CLI](core/cli) and the library in [`src`](core/src).
- [`docs`](docs): use cases, the source of the planned documentation site.
- [`library`](library): placeholder for the planned community library of shared Tests.
- [`demo-video`](demo-video): the SvelteKit app that renders the demo film.
- [`.github/workflows`](.github/workflows): publishing to npm.

## Roadmap

**Shipped.** The MVP: the `version: 1` Test format, evals, the commands `init`, `compile`, `list`,
`validate`, `eval` and `run`, and the `--changed`, `--staged` and `--base` scopes.

**Planned.**

- Selectors: typed selection of files or folders, selecting a folder by its children and counting
  them, and `!` glob exclusions.
- Findings and reporting: line, quote, reason and fix; JSON reports; GitHub annotations.
- Evals and benchmarks: the same evals across models, compared for accuracy, consistency, speed and
  cost, and a warning when `test.yaml` is older than its `TEST.md`.
- CLI: `targets <id>` to list what a Test inspects, and `docs` to ship the agent skills.
- Integrations: a GitHub Action, and plugins for Vitest, Bun, Playwright Test and Jest.
- Community library: shared Tests installed with `add <id>`, screened for malware and prompt
  injection.
- Documentation site.

Track it in [Roadmap #1](https://github.com/feuersteiner/agentests/issues/1), where items become
linked sub-issues as work starts, and in [open issues](https://github.com/feuersteiner/agentests/issues).

## Community and contributing

Bring questions and ideas to [Discord](https://discord.gg/kESK4bgEPW), and bugs and feature
requests to [GitHub Issues](https://github.com/feuersteiner/agentests/issues). To contribute, start
with [AGENTS.md](AGENTS.md); [core/AGENTS.md](core/AGENTS.md) maps the package, which needs only
Node, while the repository uses Bun for development. Pick a roadmap item or an open issue and say
so there or on Discord before you start.

## License

[MIT](LICENSE).
