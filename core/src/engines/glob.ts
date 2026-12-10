import { Minimatch } from 'minimatch';

const compiled = new Map<string, Minimatch>();

/** Compiles a glob once: dotfiles match, forward slashes only, no `!` negation. */
const compile = (glob: string): Minimatch => {
	let matcher = compiled.get(glob);
	if (!matcher) {
		matcher = new Minimatch(glob, { dot: true, nonegate: true, platform: 'linux' });
		compiled.set(glob, matcher);
	}
	return matcher;
};

/** True when any of the globs matches the path. */
export const glob = (path: string, globs: readonly string[]): boolean =>
	globs.some((pattern) => compile(pattern).match(path));
