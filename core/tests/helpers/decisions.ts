import { tmpdir } from 'node:os';

/** The token usage the decisions stub reports with every answer, named as the OpenAI decisions API names it. */
export interface DecisionUsage {
	input_tokens: number;
	output_tokens: number;
}

/**
 * A stub of the OpenAI decisions endpoint the decide engine posts to: every question gets
 * `probability`, the score its argument gives, and each answer carries `usage` when the last
 * argument is a usage object, none when it is `null`. With usage, the first request answers last and
 * each later one sooner, so concurrent answers arrive out of request order. It runs in a child process because `runCli`
 * blocks this one, from the OS temp directory so Bun loads no `.env`, and listens on localhost, the
 * only HTTP host the config accepts.
 */
const SERVER = `
const probability = Number(process.argv.at(-2));
const usage = JSON.parse(process.argv.at(-1));
let requests = 0;
const server = Bun.serve({
	hostname: 'localhost',
	port: 0,
	fetch: async (request) => {
		const { questions } = await request.json();
		requests += 1;
		if (usage !== null) await Bun.sleep(Math.max(0, 40 - 10 * requests));
		return Response.json({
			answers: questions.map(({ name }) => ({ type: 'predicate', name, probability })),
			...(usage === null ? {} : { usage })
		});
	}
});
console.log(server.port);
`;

/** Runs with the base URL of a fresh decisions stub answering `probability`, with `usage` when given, then always stops it. */
export const inDecisionServer = async <T>(
	probability: number,
	run: (url: string) => T | Promise<T>,
	usage?: DecisionUsage
): Promise<T> => {
	const args = [String(probability), JSON.stringify(usage ?? null)];
	const child = Bun.spawn([process.execPath, '-e', SERVER, ...args], {
		cwd: tmpdir(),
		stdout: 'pipe',
		stderr: 'inherit',
		env: { PATH: process.env.PATH ?? '' }
	});
	try {
		const reader = child.stdout.getReader();
		const { value } = await reader.read();
		reader.releaseLock();
		const port = Number(new TextDecoder().decode(value).trim());
		if (!Number.isInteger(port) || port <= 0) throw new Error('The decisions stub did not start');
		return await run(`http://localhost:${port}/v1`);
	} finally {
		child.kill();
		await child.exited;
	}
};
