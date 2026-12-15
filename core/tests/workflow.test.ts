import { test, expect } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { project } from './index.ts';
test('isolates projects with the same relative file names', async () => {
	const a = await project({ 'src/file': 'first' });
	const b = await project({ 'src/file': 'second' });
	try {
		await a.write({ 'src/file': 'changed' });
		expect(await readFile(join(b.root, 'src/file'), 'utf8')).toBe('second');
	} finally {
		await a.cleanup();
		await b.cleanup();
	}
});
