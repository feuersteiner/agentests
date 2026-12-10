import type { AgentTestTarget } from './types.ts';

/** How the decision model is told what it reads. */
const subjects: Record<AgentTestTarget, string> = {
	file: 'This file',
	dir: 'This folder, shown as one line per child with its kind, size and line count,'
};

/** The statement `judgy.tag` checks for one selector's `is`. */
export const selectPrompt = (target: AgentTestTarget, is: string): string =>
	`${subjects[target]} is ${is.trim().replace(/\.$/, '')}.`;
