/** What a Test judges: each file, or each folder by its outline. */
export type AgentTestTarget = 'file' | 'dir';

/** One entry of a Test's `select`. A source is kept when any selector keeps it. */
export interface AgentTestSelector {
	/** Names the selector in the dry run and in reports. */
	id: string;
	/** Globs on the source path. One must match. */
	from: readonly string[];
	/** A regex that must hit at least one line of the content, or of the outline for a folder. */
	matches?: string;
	/** What the source must be, asked of the decision model once `from` and `matches` pass. */
	is?: string;
}
