import type { AgentTestUsage } from '../../src/engines/types.ts';

/** The model calls of one command and the tokens they used, summed in whatever order they answer. */
export interface Report {
	/** Counts one model call and adds its tokens. */
	add: (usage: AgentTestUsage) => void;
	/** The `Report: ` line `--report` prints. */
	toLine: () => string;
}

/** One token count: its sum when every call reported it, else `not reported`, since a partial sum would read as the whole. */
const toTokens = (kind: string, sum: number, reported: boolean): string =>
	reported ? `${sum} ${kind} token(s)` : `${kind} tokens not reported`;

/**
 * A report that starts at zero: `Report: <n> model call(s), <input> input token(s), <output>
 * output token(s).`, a count that a call did not report reading `input tokens not reported` or
 * `output tokens not reported`.
 */
export const createReport = (): Report => {
	let calls = 0;
	const input = { sum: 0, reported: true };
	const output = { sum: 0, reported: true };
	return {
		add: ({ inputTokens, outputTokens }) => {
			calls += 1;
			if (inputTokens === undefined) input.reported = false;
			else input.sum += inputTokens;
			if (outputTokens === undefined) output.reported = false;
			else output.sum += outputTokens;
		},
		toLine: () =>
			[
				`Report: ${calls} model call(s)`,
				toTokens('input', input.sum, input.reported),
				`${toTokens('output', output.sum, output.reported)}.`
			].join(', ')
	};
};
