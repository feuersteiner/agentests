import type { AgentTestEngines, AgentTestEnginesConfig, AgentTestEnv } from './types.ts';
import { createCountEngine } from './count.ts';
import { createDecideEngine } from './decide.ts';
import { createGlobEngine } from './glob.ts';
import { createGrepEngine } from './grep.ts';
import { createWordEngine } from './word.ts';

export { forEachChar } from './count.ts';

/** Creates independent pattern caches and a lazily initialized decision model; throws when its API key is missing from `env`. */
export const createEngines = (
	settings: AgentTestEnginesConfig,
	env: AgentTestEnv
): AgentTestEngines => ({
	glob: createGlobEngine(),
	grep: createGrepEngine(),
	count: createCountEngine(),
	word: createWordEngine(),
	decide: createDecideEngine(settings.decision, env)
});
