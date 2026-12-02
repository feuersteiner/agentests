import { Agentests } from '../../src/index.ts';
import { ENV } from './fixtures.ts';
import type { AgentTestEngine, AgentTestEngines } from '../../src/engines/types.ts';
import type { AgentTestConfig } from '../../src/loader/types.ts';

/** An engine standing in for the decision model when nobody stubbed it: rejects instead of reaching a model. */
const unreachable: AgentTestEngine = async () => {
	throw new Error('StubAgentests: decide is not stubbed and never reaches a model');
};

/** The real `Agentests` built with `ENV`, with the given engines stubbed; decide, when not given, rejects, glob, grep, count, and word stay real unless given. */
export class StubAgentests extends Agentests {
	constructor(config: AgentTestConfig, stubs: Partial<AgentTestEngines> = {}) {
		super(config, ENV);
		Object.assign(this.engines, { decide: unreachable }, stubs);
	}
}
