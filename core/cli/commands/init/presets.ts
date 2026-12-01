import type { AgentTestDecisionConfig } from '../../../src/engines/types.ts';
import type { AgentTestConfig } from '../../../src/loader/types.ts';

/** A provider the config's `decision` section accepts. */
type DecisionProvider = AgentTestDecisionConfig['api'];

/** The config `init` writes: every section but `ignore`, which the schema defaults. */
export type InitConfig = Omit<AgentTestConfig, 'ignore'>;

/** The `decision` section for each provider. */
const DECISION_PRESETS: Record<DecisionProvider, AgentTestDecisionConfig> = {
	openai: {
		api: 'openai',
		url: 'https://api.openai.com/v1',
		model: 'gpt-6-luna',
		apiKeyEnv: 'OPENAI_API_KEY'
	},
	jev: {
		api: 'jev',
		url: 'https://api.typesafe.ai/v1',
		model: 'jev-latest',
		apiKeyEnv: 'TYPESAFE_AI_API_KEY'
	}
};

/** The providers there is a `decision` preset for. */
export const DECISION_PROVIDERS = Object.keys(DECISION_PRESETS) as DecisionProvider[];

/** The config built from the chosen provider's preset. */
export const toConfig = (decision: DecisionProvider): InitConfig => ({
	decision: DECISION_PRESETS[decision]
});
