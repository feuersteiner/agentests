const compiled = new Map<string, RegExp>();

/** Compiles a pattern once. It has no flags: a test is applied to one line at a time. */
const compile = (pattern: string): RegExp => {
	let regex = compiled.get(pattern);
	if (!regex) {
		regex = new RegExp(pattern);
		compiled.set(pattern, regex);
	}
	return regex;
};

/** The line numbers, from 1, of the lines the pattern hits. */
export const matches = (lines: readonly string[], pattern: string): number[] => {
	const regex = compile(pattern);
	return lines.flatMap((line, index) => (regex.test(line) ? [index + 1] : []));
};
