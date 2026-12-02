import { TESTS_FOLDER, toTestFolder } from '../../config/paths.ts';

const ABOUT = 'agentests checks a repository against rules stated in plain language.';

const ROOT = 'Run commands from the repository root.';

/** A fence longer than any backtick run in `text`, so `text` cannot close it. */
const toFence = (text: string): string => {
	const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	return '`'.repeat(Math.max(3, longest + 1));
};

/** Numbers the steps in order. */
export const toSteps = (steps: string[]): string =>
	['## Steps', '', ...steps.map((step, index) => `${index + 1}. ${step}`)].join('\n');

/** Heading and job: `test.yaml` and evals from the rule. */
export const toCompileIntro = (id: string): string =>
	[
		`# Compile the agentests Test \`${id}\``,
		'',
		`${ABOUT} Turn the rule below into \`${toTestFolder(id)}/test.yaml\` and evals that prove it. ${ROOT}`
	].join('\n');

/** Heading and job: the missing `TEST.md` of a named Test. */
export const toRuleIntro = (id: string): string =>
	[
		`# Write the rule of the agentests Test \`${id}\``,
		'',
		`${ABOUT} \`${toTestFolder(id)}/TEST.md\` is missing or blank: write it from the person's request, then compile it. ${ROOT}`
	].join('\n');

/** Heading and job: name a Test, then write its `TEST.md`. */
export const NEW_TEST_INTRO = [
	'# Write the rule of a new agentests Test',
	'',
	`${ABOUT} Each Test is a folder in \`${TESTS_FOLDER}/\` whose \`TEST.md\` states one rule. Write a new Test's \`TEST.md\` from the person's request, then compile it. ${ROOT}`
].join('\n');

/** The rule verbatim, in a fence it cannot close. */
export const toQuote = (id: string, rule: string): string => {
	const fence = toFence(rule);
	return [
		'## The rule',
		'',
		`From \`${toTestFolder(id)}/TEST.md\`.`,
		'',
		`${fence}markdown\n${rule}${rule.endsWith('\n') ? '' : '\n'}${fence}`
	].join('\n');
};

/** The config and keys the commands need, and who supplies them. */
export const LIMITS =
	'Leave `TEST.md` as it is. If the config is missing, ask the person to run `npx agentests init`. `eval` needs the API keys the config names; ask the person for a missing one.';

/** Its fields, YAML quoting, the regular expression dialect, and glob wildcards. */
export const FIELDS = [
	'## test.yaml',
	'',
	'`version` is `1`, `id` is the folder name in lowercase kebab-case, and `title` and `description` are required text. `select` is optional: a map with at least one of `glob`, `grep`, `count`, `decide`, or a nonempty list of selectors, each with an `id` (kebab-case, unique among the selectors) and at least one of those four; without it every source (file or directory) is inspected. `assert` is a nonempty list; each assertion has an `id` (kebab-case, unique in the Test), a `description`, the statement a source must satisfy, an `error`, an optional `grep`, an optional `count`, and an optional `each`, `line` (the default) or `file`. `count` is a map of at least one of `lines`, `words`, `chars`, and `mentions`, each a map of at least one of `min`, `max`, and `exactly`, whole numbers from 0 to 9007199254740991, with `exactly` alone and `min` not above `max`; `mentions` also takes one of `word`, a word or phrase or a list of them, and `pattern`, a regular expression or a list of them. An assertion with a `count` takes no `grep`, and its `count.lines` needs `each: file`. `thresholds` is optional, with `warn` and `fail`, each a number from 0 to 1 that defaults to 0.25 and 0.75; `warn` must not exceed `fail`. `gate` is optional: a nonempty list of conditions, each a map of at least one of `fail` and `warn` (an assertion id of this Test, or a nonempty list of them), `count` (`fail`, `warn`, or both, each a whole number from 1 to the number of assertions), and `and` and `or` (a nonempty list of conditions). `assumes` is optional, at the top level and on any assertion: text stating what must stay true for the Test, or that assertion, to be viable, such as a policy or a use of the repository that the rule relies on and the checks cannot see. Write it only where the rule or this repository states such a fact, and leave it out rather than guess; `run` and `eval` do not read it.',
	'',
	'Single-quote patterns, statements, and any text containing a colon followed by a space, which otherwise breaks the YAML. `grep` is a case-sensitive JavaScript regular expression; `^` and `$` match only the ends of what it is given: each line with `each: line`, so the pattern cannot span lines, and the whole content with `each: file` and in `select`. In a `glob`, `*` stays within one path segment and `**` crosses them.'
].join('\n');

/** A gate over the assertions of the example `test.yaml`. */
export const GATE_EXAMPLE = [
	'```yaml',
	'gate:',
	'  - fail: [no-stack-trace, no-sql]',
	'  - count: { warn: 3 }',
	'```'
].join('\n');

/** A select whose places need different filters, written as a list of selectors. */
export const SELECTORS_EXAMPLE = [
	'```yaml',
	'select:',
	'  - id: content',
	"    glob: 'content/**/*.md'",
	'  - id: priced-emails',
	"    glob: 'emails/**/*.md'",
	"    grep: '\\$|€|[Pp]rice'",
	'```'
].join('\n');

/** An assertion that needs the whole file, written with `each: file`. */
export const EACH_EXAMPLE = [
	'```yaml',
	'  - id: doc-matches-code',
	'    description: Every function with a doc comment does what that comment states.',
	'    error: Update the comment or the code.',
	'    each: file',
	'```'
].join('\n');

/** Two assertions that a count settles with no model call, one over the whole file and one on each line. */
export const COUNT_EXAMPLE = [
	'```yaml',
	'  - id: few-todos',
	'    description: A file holds at most three TODO markers.',
	'    error: Resolve or ticket the TODOs; at most three per file.',
	'    each: file',
	'    count:',
	'      mentions: { word: TODO, max: 3 }',
	'  - id: line-width',
	'    description: No line is longer than 120 characters.',
	'    error: Wrap the line at 120 characters.',
	'    count:',
	'      chars: { max: 120 }',
	'```'
].join('\n');

/** The counting rules, word for word as the README and `core/AGENTS.md` state them. */
export const COUNT_RULES = [
	'A line ends at `\\n`, `\\r\\n` or a lone `\\r`, and a final line ending adds no line.',
	'A word character is a letter, a mark, a decimal digit or connector punctuation such as `_` (Unicode categories `L`, `M`, `Nd` and `Pc`), of any script; a number that is not a decimal digit, such as `½`, `²` or `Ⅻ`, is not one.',
	"A word is a run of word characters, joined across one apostrophe (`'` or `’`) between two word characters or one `.` or `,` between two decimal digits; any other code point ends it, a colon or a hyphen included, and a run in a script written without spaces is one word.",
	'A char is a code point, except that these add none: a line ending (`\\n` or `\\r`), a mark (category `M`, such as an accent or a variation selector), an emoji skin-tone modifier (U+1F3FB to U+1F3FF), a tag character (U+E0001 to U+E007F), the byte order mark (U+FEFF), a zero-width joiner (U+200D), the code point right after a zero-width joiner when a char comes before the joiner on its line, and a regional indicator (U+1F1E6 to U+1F1FF) right after a regional indicator that began a char, the two making one char (a flag).',
	"A `word` matches where its code points, case-folded, equal the text's, with no word character right before or after it, its spaces and other code points as written; matches never overlap, each found from the left after the one before.",
	"To case-fold a code point, map it to upper case, then that to lower case, with JavaScript's locale-free `toUpperCase` and `toLowerCase`, a step that would give more than one code point leaving it as it was; `İ` and `ı` fold only to themselves. So `É` matches `é`, `Σ` matches `σ` and `ς`, `I` matches `i`, `ß` does not match `ss`, and `İ` and `ı` match only themselves.",
	'A `pattern` is a regular expression in the dialect of `grep`, case-sensitive, matched as written.',
	'Each item of a list is counted on its own and the counts are added, so text two items both match counts once for each.',
	"Categories and case mappings come from the runtime's Unicode tables, so a code point assigned in a Unicode version newer than the runtime knows can count differently, and a char is not always what a reader sees as one, as in decomposed Hangul or an Indic conjunct."
];

/** How an assertion with a `count` judges, what each unit counts, and when to write one. */
const COUNT = [
	'An assertion with a `count` is judged by it alone, with no model call: each line that is not blank, or the whole content with `each: file`, is counted, and one breaking a bound fails, whatever the thresholds; one keeping every bound clears. Its `description` states the rule for the reader and is never sent to the model. `mentions` counts the matches of a `word` or of a `pattern`.',
	...COUNT_RULES,
	'This `count` counts text; the `count` of a gate counts assertions. Write a `count` for a rule about size or wording that a number settles, such as a length limit, a word that must never appear (`max: 0`), or one that must appear (`min: 1`, with `each: file`), and `each: file` to count over the whole file:'
].join(' ');

/** How `select`, with one map or several selectors, `assert`, and `gate` judge a source, line by line or as a whole file, how a `count` judges, and what `grep` cannot do. */
export const RUN = [
	'## How a Test runs',
	'',
	'`select` keeps a source that passes every filter present: `glob` on its path, `grep`, `count`, and `decide` on its whole content. A list of selectors keeps a source that passes every filter of at least one selector, and inspects it once however many keep it. Each selected source then goes through each assertion. Without a `count`, its `grep`, when present, clears what it does not match; the decision model then scores how likely what is left satisfies the `description`, and one minus that score is the failure score. A failure score at or above `thresholds.fail` fails; at or above `thresholds.warn` and below `fail`, it warns; below `warn`, it clears. Without a `gate`, one failing assertion fails the Test, and a warning is printed but fails neither the Test nor an eval.',
	'',
	"`each` says what an assertion judges. With `each: line`, the default, each line holding a non-whitespace character is judged on its own: the `grep` runs on each line, and each line it matches, or every such line without a `grep`, is one model call that sees that line alone; blank lines are skipped, and an empty file clears. The source's outcome on the assertion is its worst line: one failing line fails it, else one warning line warns it, and it gets one finding. With `each: file`, the `grep` and the model see the whole content, one call per source at most. Keep the default, with a `grep`, for a rule any single line can break on its own, such as a promise or a forbidden call. Write `each: file` when the `description` needs more than one line: a whole function or its doc comment, the order or position of lines (the first line, a header), something the file must contain, or anything spread over several lines:",
	'',
	EACH_EXAMPLE,
	'',
	COUNT,
	'',
	COUNT_EXAMPLE,
	'',
	"Keep one map when one set of filters picks every source the rule covers; a list inside a filter, such as `glob: ['content/**/*.md', 'emails/**/*.md']`, is one map. Write a list of selectors only when the places the rule covers need different filters, such as every Markdown file under `content/` but only the emails that mention a price; each selector's `id` names the place it picks:",
	'',
	SELECTORS_EXAMPLE,
	'',
	'A `gate` replaces that rule when the rule itself combines signals, such as two of them together; leave it out otherwise. It is judged on each source on its own, and the Test fails when one of its conditions holds for at least one source. A condition holds when every key in it holds: `fail` when each assertion named fails; `warn` when each one warns or fails; `count` when at least `fail` assertions fail and at least `warn` warn or fail; `and` when every condition in it holds; `or` when at least one does. On a source the gate passes, failures are printed as warnings; on a source it fails with warnings alone, they are printed as failures. This gate fails a source that sends both a stack trace and SQL, or that warns or fails on at least three assertions:',
	'',
	GATE_EXAMPLE,
	'',
	"So `grep` only narrows the model to suspect content: `grep: 'MIT License'` would send only the files that have the header. To require content, leave `grep` out and write `each: file`, since no single line holds what is missing."
].join('\n');

/** What the decision model is good at, how to split a rule for it into one domain and one property per assertion, how to write a `description`, where an exception goes, when to change the thresholds, and what calls cost. */
export const CRITERIA = [
	'## One property per assertion',
	'',
	'The decision model is a small, fast classifier that answers one yes-or-no question: does the source satisfy the `description`? It sees only that statement and one line, or one source\'s whole content with `each: file`, and it judges one observable thing well and a fuzzy concept badly. So do not ask whether a response "reveals internals": ask about each signal separately, one property per assertion, as the example does.',
	'',
	'A Test checks one domain through many small questions: as many assertions as the rule has properties that could fail on their own, never a few broad ones. When the person asks for a number of assertions, reach it with distinct properties, never with a repeated check, padding, or several conditions in one assertion.',
	'',
	'Write each `description` so that:',
	'',
	'- it states one property: if two parts could fail independently, split them, so "The reply approves the refund and submits it." becomes two assertions, and each failure is its own finding with its own `error`;',
	'- it names the subject and what it must or must not hold, such as "No response includes a stack trace.", not "The response is safe.";',
	'- it is one short sentence, worded like the other descriptions of the Test, with no double negative, and when the line between passing and failing is subtle, it says what counts and what does not;',
	'- it stands alone: the model sees neither the rule nor the other assertions, so it states any fact the judgment needs, such as the number of days a refund may take, and never refers to another assertion;',
	'- it asks about meaning: the model does not count, compute, or compare dates reliably, so write a `count` to count lines, words, chars, or mentions of a word or pattern, and say in your report when the rule needs any other count, such as the refund options a reply offers, arithmetic, or a date comparison.',
	'',
	'Conditions that must all hold are one assertion each: any one failing is a finding with that assertion\'s `error`, which says what to change. An exception or a legitimate alternative the rule allows must never fail: leave it out with `select`, which skips it, or with the `grep` that gates the model, which clears it, when they can express it; else add it as a clause of the `description` of each assertion it applies to, such as "No reply promises a result, except in refund terms." An assertion with a `count` sends its `description` to no model and takes no `grep`, so its exception goes in `select` or in what its `count` counts, such as a `pattern` that leaves the allowed form out.',
	'',
	'Keep the default `thresholds` unless the cost of a wrong verdict calls for others, and never move them to make one eval match.',
	'',
	'A `description` states the condition for passing; a `decide` in `select`, the condition for being selected. `glob`, `grep`, and `count` are local and free, but each assertion without a `count` costs one model call per line reaching it with `each: line`, and one per source with `each: file`, so every split adds calls. A `decide` in `select` costs one model call per criterion, one for text and one per item for a list, for each source that passes the `glob`, `grep`, and `count` of its selector, at most: none when a selector without `decide` keeps the source, the others asked in list order until one keeps it, and a `decide` several selectors share asked once. Narrow with `select`, and put a broad `grep` for the forbidden content ahead of the model, which clears its false alarms; without a `grep`, `each: line` calls the model once for every line that is not blank.'
].join('\n');

/** A valid `test.yaml` that breaks a fuzzy rule into four signals, one assertion each, with an `assumes` on the Test and on the assertion whose `grep` relies on one. */
export const EXAMPLE = [
	'## Example',
	'',
	'```yaml',
	'version: 1',
	'id: errors-hide-internals',
	'title: Error responses hide internals',
	'description: Error responses from the routes reveal no internals.',
	'assumes: Clients outside the company receive the error responses of these routes.',
	'select:',
	"  glob: 'src/routes/**/*.ts'",
	'assert:',
	'  - id: no-stack-trace',
	'    description: No response includes a stack trace.',
	'    error: Log the stack trace instead.',
	"    grep: '[Ss]tack'",
	'  - id: no-sql',
	'    description: No response includes an SQL query.',
	'    error: Send a generic message instead.',
	"    grep: 'SQL|[Ss]ql|[Qq]uery|SELECT|INSERT|UPDATE|DELETE'",
	'  - id: no-file-path',
	'    description: No response includes a server file path.',
	'    error: Remove the file path.',
	"    grep: '__dirname|__filename|[Pp]ath|/(home|var|srv|usr|etc)/'",
	'  - id: no-internal-host',
	'    description: No response names an internal host or address.',
	'    error: Remove the internal host.',
	"    grep: '[Hh]ost|\\.internal|\\b(10|127|192\\.168)\\.\\d'",
	'    assumes: Internal hosts end in .internal or use a private address.',
	'```'
].join('\n');

/** How an eval's outcome is derived, and the example's eval tree. */
export const EVALS = [
	'Each eval folder is the root of its own run. Its outcome is `skip` when nothing is selected, `fail` when the Test fails (without a `gate`, on any failing assertion), else `pass`, with or without warnings.',
	'',
	'```text',
	'.agents/tests/errors-hide-internals/evals/',
	'  stack-trace-sent/',
	'    eval.yaml             expect: fail',
	'    src/routes/user.ts    res.status(500).send(err.stack);',
	'  sql-sent/',
	'    eval.yaml             expect: fail',
	'    src/routes/user.ts    res.status(500).send(`Bad query: ${sql}`);',
	'  file-path-sent/',
	'    eval.yaml             expect: fail',
	'    src/routes/user.ts    res.status(500).send(__filename);',
	'  internal-host-sent/',
	'    eval.yaml             expect: fail',
	"    src/routes/user.ts    res.status(502).send('db.internal:5432');",
	'  stack-trace-only-logged/',
	'    eval.yaml             expect: pass',
	"    src/routes/user.ts    console.error(err.stack); res.status(500).send('Error');",
	'  logger-is-not-a-route/',
	'    eval.yaml             expect: skip',
	'    src/lib/log.ts        console.error(err.stack);',
	'```'
].join('\n');

/** Its format, with an example. */
export const TEST_MD = [
	'## TEST.md',
	'',
	"Plain language the person can read and correct: a `#` heading, the rule in one or two sentences in their words, where it applies in this repository's terms, and any exceptions. No regular expressions or model statements.",
	'',
	'```markdown',
	'# Error responses hide internals',
	'',
	'Error responses from routes under `src/routes/` reveal no stack trace, SQL, file path, or internal host.',
	'',
	'Exceptions: details that are only logged.',
	'```'
].join('\n');
