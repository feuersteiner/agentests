import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import type { Files } from './types.ts';
export const project = async (files: Files = {}) => {
	const root = await mkdtemp(join(tmpdir(), 'agentests-'));
	const write = async (entries: Files) => {
		for (const [name, data] of Object.entries(entries)) {
			const path = join(root, name);
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, data);
		}
	};
	const cleanup = () => rm(root, { recursive: true, force: true });
	try {
		await write(files);
		return { root, write, cleanup };
	} catch (error) {
		await cleanup();
		throw error;
	}
};
