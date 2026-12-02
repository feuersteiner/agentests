import { command, type Command, type Handler } from 'clinguini';
import { Agentests } from '../../src/index.ts';
import type { AgentTestFindingOutcome, AgentTestResult } from '../../src/assert/types.ts';
import { loadConfig } from '../../src/loader/index.ts';
import type { AgentTestScope } from '../../src/scope/types.ts';
import { message } from '../helpers/error.ts';
import { toQuote } from '../helpers/quote.ts';
import { createReport } from '../helpers/report.ts';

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
		{ name: 'base', type: 'string', description: 'Select changes against a base ref.' },
		{ name: 'report', type: 'boolean', description: 'Print the model calls and tokens used.' },
		{ name: 'verbose', type: 'boolean', description: 'Also print progress lines as it works.' }
	],
	handler: async ({ params, flags }): Promise<void> => {
		try {
			const scope = toScope(flags);
			const report = flags.report === true ? createReport() : undefined;
			const log = flags.verbose === true ? (line: string) => console.log(line) : undefined;
			const agentests = new Agentests(loadConfig(), process.env, report?.add, log);
			const results = await agentests.run(scope, params.id);
			for (const line of toLines(results)) console.log(line);
			if (report) console.log(report.toLine());
			process.exitCode = results.some(({ failed }) => failed) ? 1 : 0;
		} catch (error) {
			console.error(`Error: ${message(error)}`);
			process.exitCode = 2;
		}
	}
});
