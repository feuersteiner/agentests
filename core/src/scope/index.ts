import { scope } from 'simpfs';
import type { Source } from 'simpfs';

/** Lists the sources a run looks at: the files and folders under a root, through simpfs. */
export class ScopeOrchestrator {
	constructor(private readonly ignore: readonly string[]) {}

	/**
	 * Every file and folder under `root` that no `ignore` glob drops, sorted by path.
	 * An ignored folder drops everything below it; `.git` and symbolic links are never listed.
	 * The root is the repository for `run`, and an eval folder for `eval`.
	 */
	public readonly run = (root = '.'): Source[] => scope(root, [], this.ignore);
}
