/**
 * Stand-in for `simpfs` until it is published: the same exports and signatures agentests uses.
 * Text files and folders only, no images. Swap it for the package by removing the `simpfs` path
 * in `core/tsconfig.json` and adding `simpfs` to the dependencies.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Minimatch } from 'minimatch';

export enum FileKindEnum {
	Text = 'text',
	Image = 'image',
	Directory = 'directory'
}

export class SimpfsError extends Error {
	public override readonly name = 'SimpfsError';
}

export abstract class Source {
	public abstract readonly kind: FileKindEnum;
	public abstract readonly size: number;
	public abstract readonly content: string;
	public readonly name: string;

	public constructor(public readonly path: string) {
		this.name = path.slice(path.lastIndexOf('/') + 1);
	}
}

export class TextSource extends Source {
	public readonly kind = FileKindEnum.Text;
	public readonly size: number;
	public readonly content: string;
	public readonly lines: readonly string[];

	public constructor(path: string, read: () => Uint8Array) {
		super(path);
		const bytes = read();
		this.size = bytes.length;
		this.content = new TextDecoder().decode(bytes);
		this.lines =
			this.content === '' ? [] : this.content.replace(/(\r\n|\n|\r)$/, '').split(/\r\n|\n|\r/);
	}
}

export class DirectorySource extends Source {
	public readonly kind = FileKindEnum.Directory;

	public constructor(
		path: string,
		public readonly children: readonly Source[]
	) {
		super(path);
	}

	public get size(): number {
		return this.children.reduce((total, child) => total + child.size, 0);
	}

	/** One line per child, as simpfs writes it. */
	public get content(): string {
		return this.children
			.map((child) =>
				child instanceof TextSource
					? `${child.path}  text  ${child.size} bytes  ${child.lines.length} lines`
					: `${child.path}  directory  ${(child as DirectorySource).children.length} children`
			)
			.join('\n');
	}
}

/** Every text file and folder under `base` that the selectors keep, sorted by path. */
export const scope = (
	base = '.',
	selectors: readonly string[] = [],
	ignored: readonly string[] = []
): Source[] => {
	if (ignored.some((glob) => glob.startsWith('!')))
		throw new SimpfsError('A glob cannot start with "!"');
	const globs = ignored.map((glob) => new Minimatch(glob, { dot: true, platform: 'linux' }));
	const isIgnored = (path: string): boolean =>
		globs.some((glob) => glob.match(path) || glob.match(`${path}/`));
	const all: Source[] = [];
	const visit = (folder: string): Source[] =>
		readdirSync(join(base, folder), { withFileTypes: true }).flatMap((entry): Source[] => {
			const path = folder ? `${folder}/${entry.name}` : entry.name;
			if (entry.name === '.git' || entry.isSymbolicLink() || isIgnored(path)) return [];
			if (entry.isDirectory()) {
				const children = visit(path).sort((a, b) => (a.path < b.path ? -1 : 1));
				if (children.length === 0) return [];
				const directory = new DirectorySource(path, children);
				all.push(directory);
				return [directory];
			}
			const bytes = entry.isFile() ? readFileSync(join(base, path)) : undefined;
			if (!bytes || bytes.subarray(0, 8000).includes(0)) return [];
			const text = new TextSource(path, () => bytes);
			all.push(text);
			return [text];
		});
	visit('');
	const kinds: readonly string[] = Object.values(FileKindEnum);
	const wanted = selectors.filter((selector) => kinds.includes(selector));
	const paths = selectors
		.filter((selector) => !kinds.includes(selector))
		.map((glob) => new Minimatch(glob, { dot: true, platform: 'linux' }));
	return all
		.filter(
			(source) =>
				(wanted.length === 0 || wanted.includes(source.kind)) &&
				(paths.length === 0 || paths.some((glob) => glob.match(source.path)))
		)
		.sort((a, b) => (a.path < b.path ? -1 : 1));
};
