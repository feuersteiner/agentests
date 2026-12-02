import { command, type Command } from 'clinguini';
import { Agentests } from '../../src/index.ts';
import type { AgentTestEvalResult, AgentTestEvalsResult } from '../../src/eval/types.ts';
import { loadConfig } from '../../src/loader/index.ts';
import { message } from '../helpers/error.ts';
import { createReport } from '../helpers/report.ts';

/** The number of warnings among an eval's findings. */
const toWarnings = ({ findings }: AgentTestEvalResult): number =>
	findings.filter(({ outcome }) => outcome === 'warn').length;

/** One `<test>/<eval>  expected <expect>, got <actual>` line per eval that does not match or has a warning, in result order; `, <n> warning(s)` ends the line of an eval with warnings. */
const toLines = (results: AgentTestEvalsResult[]): string[] =>
	results.flatMap(({ test, evals }) =>
		evals
			.filter((result) => !result.matches || toWarnings(result))
			.map((result) => {
				const warnings = toWarnings(result);
				const { id, expect } = result.eval;
				return `${test.id}/${id}  expected ${expect}, got ${result.actual}${warnings ? `, ${warnings} warning(s)` : ''}`;
			})
	);

/** Whether any eval does not match. */
const mismatches = (results: AgentTestEvalsResult[]): boolean =>
	results.some(({ evals }) => evals.some(({ matches }) => !matches));

/** The `<matching> of <total> eval(s) match.` line, counted across every Test. */
const toCount = (results: AgentTestEvalsResult[]): string => {
	const evals = results.flatMap((result) => result.evals);
	const matching = evals.filter(({ matches }) => matches).length;
	return `${matching} of ${evals.length} eval(s) match.`;
};

export const evalCommand: Command = command({
	name: 'eval',
	description: 'Run labeled test examples.',
	params: [{ name: 'id', optional: true, description: 'Exact test ID; omit for all.' }],
	flags: [
		{ name: 'report', type: 'boolean', description: 'Print the model calls and tokens used.' },
		{ name: 'verbose', type: 'boolean', description: 'Also print progress lines as it works.' }
	],
	handler: async ({ params, flags }): Promise<void> => {
		try {
			const report = flags.report === true ? createReport() : undefined;
			const log = flags.verbose === true ? (line: string) => console.log(line) : undefined;
			const agentests = new Agentests(loadConfig(), process.env, report?.add, log);
			const results = await agentests.eval(params.id);
			for (const line of toLines(results)) console.log(line);
			console.log(toCount(results));
			if (report) console.log(report.toLine());
			process.exitCode = mismatches(results) ? 1 : 0;
		} catch (error) {
			console.error(`Error: ${message(error)}`);
			process.exitCode = 2;
		}
	}
});
