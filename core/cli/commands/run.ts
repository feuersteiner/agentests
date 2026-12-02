import { command, type Command, type Handler } from 'clinguini';
import { Agentests } from '../../src/index.ts';
import type { AgentTestFindingOutcome, AgentTestResult } from '../../src/assert/types.ts';
import { loadConfig } from '../../src/loader/index.ts';
import type { AgentTestScope } from '../../src/scope/types.ts';
import { message } from '../helpers/error.ts';

type Flags = Parameters<Handler>[0]['flags'];

/** The scope the flags name: all sources without one; more than one is an error. */
const toScope = ({ changed, staged, base }: Flags): AgentTestScope => {
	const given = [changed === true, staged === true, typeof base === 'string'].filter(Boolean);
	if (given.length > 1) throw new Error('Use only one of --changed, --staged, and --base');
	if (changed === true) return { kind: 'changed' };
	if (staged === true) return { kind: 'staged' };
	if (typeof base === 'string') return { kind: 'base', ref: base };
	return { kind: 'all' };
};

/** The most grapheme clusters a printed quote holds, its ellipsis included. */
const QUOTE_LENGTH = 120;

/** Splits text into what a reader sees as one character each. */
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * What `JSON.stringify` leaves unescaped that a terminal may act on or show out of order: DEL,
 * the C1 controls, the line and paragraph separators, and the bidirectional marks and controls.
 */
const UNSAFE =
	/[\u{7f}-\u{9f}\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu;

/**
 * A line's text as one safe printed field: trimmed, cut to `QUOTE_LENGTH` grapheme clusters, the
 * last one replaced by `…` when it is longer, never splitting a character, then written as a JSON
 * string, with every control and the characters `UNSAFE` names escaped, so it stays on one line,
 * moves no cursor, and parses back with `JSON.parse`.
 */
const toQuote = (text: string): string => {
	const trimmed = text.trim();
	const clusters: string[] = [];
	for (const { segment } of GRAPHEMES.segment(trimmed)) {
		clusters.push(segment);
		if (clusters.length > QUOTE_LENGTH) break;
	}
	const shown =
		clusters.length > QUOTE_LENGTH ? `${clusters.slice(0, QUOTE_LENGTH - 1).join('')}…` : trimmed;
	return JSON.stringify(shown).replace(
		UNSAFE,
		(character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
	);
};

/** What one printed finding says besides its path, Test, and assertion: a finding, or one of its lines. */
interface Printed {
	outcome: AgentTestFindingOutcome;
	detail?: string;
	line?: number;
	quote?: string;
}

/** One printed finding: `<path>[:<line>]  <test>/<assertion>  [Warning: ]<error>[  <detail>][  <quote>]`. */
const toLine = (
	path: string,
	name: string,
	error: string,
	{ outcome, detail, line, quote }: Printed
): string =>
	[
		line === undefined ? path : `${path}:${line}`,
		name,
		`${outcome === 'warn' ? 'Warning: ' : ''}${error}`,
		...(detail === undefined ? [] : [detail]),
		...(quote === undefined ? [] : [toQuote(quote)])
	].join('  ');

/**
 * The printed findings, in result order: one line per line a finding names, with `each: line`, as
 * `<path>:<line>  <test>/<assertion>  <error>` and the line quoted; else one line for the finding,
 * as `<path>  <test>/<assertion>  <error>`. A warning's error starts with `Warning: `, and the
 * bounds a `count` breaks follow the error.
 */
const toLines = (results: AgentTestResult[]): string[] =>
	results.flatMap(({ test, findings }) =>
		findings.flatMap((finding) => {
			const { source, assertion } = finding;
			const name = `${test.id}/${assertion.id}`;
			if (!finding.lines.length) return [toLine(source.path, name, assertion.error, finding)];
			return finding.lines.map((line) => toLine(source.path, name, assertion.error, line));
		})
	);

export const runCommand: Command = command({
	name: 'run',
	description: 'Run repository tests.',
	params: [{ name: 'id', optional: true, description: 'Exact test ID; omit for all.' }],
	flags: [
		{ name: 'changed', type: 'boolean', description: 'Select uncommitted files.' },
		{ name: 'staged', type: 'boolean', description: 'Select staged files.' },
		{ name: 'base', type: 'string', description: 'Select changes against a base ref.' }
	],
	handler: async ({ params, flags }): Promise<void> => {
		try {
			const scope = toScope(flags);
			const results = await new Agentests(loadConfig(), process.env).run(scope, params.id);
			for (const line of toLines(results)) console.log(line);
			process.exitCode = results.some(({ failed }) => failed) ? 1 : 0;
		} catch (error) {
			console.error(`Error: ${message(error)}`);
			process.exitCode = 2;
		}
	}
});
