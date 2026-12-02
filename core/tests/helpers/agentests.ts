import { Agentests } from '../../src/index.ts';
import { ENV } from './fixtures.ts';
import type { AgentTestEngine, AgentTestEngines } from '../../src/engines/types.ts';
import type { AgentTestConfig } from '../../src/loader/types.ts';
import type { AgentTestLogListener } from '../../src/types.ts';

/** An engine standing in for the decision model when nobody stubbed it: rejects instead of reaching a model. */
const unreachable: AgentTestEngine = async () => {
	throw new Error('StubAgentests: decide is not stubbed and never reaches a model');
};

/** The real `Agentests` built with `ENV` and `onLog`, when given, with the given engines stubbed; decide, when not given, rejects, glob, grep, count, and word stay real unless given. */
export class StubAgentests extends Agentests {
	constructor(
		config: AgentTestConfig,
		stubs: Partial<AgentTestEngines> = {},
		onLog?: AgentTestLogListener
	) {
		super(config, ENV, undefined, onLog);
		Object.assign(this.engines, { decide: unreachable }, stubs);
	}
}
