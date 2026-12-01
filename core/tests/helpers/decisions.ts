import { tmpdir } from 'node:os';

/**
 * A stub of the OpenAI decisions endpoint the decide engine posts to: every question gets
 * `probability`, the score its argument gives. It runs in a child process because `runCli` blocks
 * this one, from the OS temp directory so Bun loads no `.env`, and listens on localhost, the only
 * HTTP host the config accepts.
 */
const SERVER = `
const probability = Number(process.argv.at(-1));
const server = Bun.serve({
	hostname: 'localhost',
	port: 0,
	fetch: async (request) => {
		const { questions } = await request.json();
		return Response.json({
			answers: questions.map(({ name }) => ({ type: 'predicate', name, probability }))
		});
	}
});
console.log(server.port);
`;

/** Runs with the base URL of a fresh decisions stub answering `probability`, then always stops it. */
export const inDecisionServer = async <T>(
	probability: number,
	run: (url: string) => T | Promise<T>
): Promise<T> => {
	const child = Bun.spawn([process.execPath, '-e', SERVER, String(probability)], {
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
