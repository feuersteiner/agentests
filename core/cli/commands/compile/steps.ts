import { TESTS_FOLDER, toTestFolder } from '../../config/paths.ts';

/** Compile prompt. */
export const READ_RULE = 'Read the rule: what must hold, where, and its exceptions.';

/** Rule prompts. */
export const FIND_RULE =
	"Find the rule in the person's request: what must hold, where, and its exceptions. Ask them what this repository cannot settle.";

/** Compile prompt. */
export const ONE_DOMAIN =
	'Check that the rule stays in one domain, such as legal, marketing, or customer support. If it combines unrelated domains, write no Test that covers them all: report each domain as its own rule, for its own Test, and stop.';

/** All prompts. */
export const LOOK = 'Look at the files it covers in this repository, and those just outside.';

/** Compile prompt. */
export const LIST_PROPERTIES =
	'Under each obligation the rule states, list the properties that show it kept or broken, one for each part that could fail on its own; each becomes one assertion, so no obligation is dropped. Note each exception and legitimate alternative the rule allows, which must never fail.';

/** Compile prompt. */
export const WRITE_TEST_YAML = 'Write `test.yaml` as described below, revising one that exists.';

/** Compile prompt. */
export const WRITE_EVALS =
	'Write evals: for each assertion one that breaks that assertion alone, expecting `fail`, or with a `gate`, `pass` with a warning unless one of its conditions holds on it; with a `gate`, a `fail` for each of its conditions; a `pass`; one for each exception and legitimate alternative, expecting `pass`, or `skip` when `select` leaves it out and the eval holds nothing else it selects; a `skip`; and one per edge case.';

/** Compile prompt. */
export const toValidate = (id: string): string =>
	`Run \`npx agentests validate ${id}\` until it exits 0.`;

/** Compile prompt. */
export const toEval = (id: string): string =>
	`Run \`npx agentests eval ${id}\` until every eval matches. On a mismatch, fix \`test.yaml\` or an eval that contradicts the rule, never an expected outcome or the config just to match.`;

/** Compile prompt. */
export const REPORT =
	'Report what you wrote, the assertions that check each obligation of the rule, and what `test.yaml` cannot express.';

/** New-Test prompt; `id` is the placeholder the later steps use. */
export const toName = (id: string): string =>
	`Choose an id, \`${id}\` below: lowercase kebab-case naming what the rule checks, such as \`errors-hide-internals\`, unused in \`${TESTS_FOLDER}/\`.`;

/** Named rule prompt. */
export const toReadFolder = (id: string): string =>
	`Read any \`test.yaml\` or evals already in \`${toTestFolder(id)}/\`.`;

/** Rule prompts. */
export const toWriteTestMd = (id: string): string =>
	`Write \`${toTestFolder(id)}/TEST.md\` (format below) with one rule, in one domain. Each other rule, and each part of the request in another domain, such as legal, marketing, or customer support, is its own Test: run \`npx agentests compile\` again afterwards.`;

/** Rule prompts. */
export const toCompile = (id: string): string =>
	`Run \`npx agentests compile ${id}\` and follow the prompt it prints. Start your final report with the rule you wrote.`;
