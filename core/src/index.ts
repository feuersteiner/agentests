import { AssertOrchestrator } from './assert/index.ts';
import type { AgentTestResult } from './assert/types.ts';
import { createEngines } from './engines/index.ts';
import type { AgentTestEngines, AgentTestEnv, AgentTestUsageListener } from './engines/types.ts';
import { EvalOrchestrator } from './eval/index.ts';
import type {
	AgentTestEvalDefinition,
	AgentTestEvalResult,
	AgentTestEvalsResult
} from './eval/types.ts';
import { GateOrchestrator } from './gate/index.ts';
import { loadDefinitions, loadEvalDefinitions } from './loader/index.ts';
import type { AgentTestConfig, AgentTestDefinition } from './loader/types.ts';
import { ScopeOrchestrator } from './scope/index.ts';
import type { AgentTestScope } from './scope/types.ts';
import { SelectOrchestrator } from './select/index.ts';
import type { Source } from './sources/index.ts';
import type { AgentTestLogListener } from './types.ts';

/**
 * The main class: builds every component from the config and the environment, and coordinates a run or an eval.
 * Throws when the environment lacks the decision API key. `onUsage`, when given, receives the token
 * usage of each model call once it answers, whichever run or eval makes it. `onLog`, when given,
 * receives each progress line, its own and the orchestrators', as they work; without it, nothing
 * is printed.
 */
export class Agentests {
	protected readonly engines: AgentTestEngines;
	private readonly onLog: AgentTestLogListener;
	private readonly scope: ScopeOrchestrator;
	private readonly select: SelectOrchestrator;
	private readonly assert: AssertOrchestrator;
	private readonly gate: GateOrchestrator;
	private readonly evaluate: EvalOrchestrator;

	constructor(
		config: AgentTestConfig,
		env: AgentTestEnv,
		onUsage?: AgentTestUsageListener,
		onLog: AgentTestLogListener = () => undefined
	) {
		this.engines = createEngines(config, env, onUsage);
		this.onLog = onLog;
		this.scope = new ScopeOrchestrator(config.ignore, onLog);
		this.select = new SelectOrchestrator(this.engines, onLog);
		this.assert = new AssertOrchestrator(this.engines, onLog);
		this.gate = new GateOrchestrator(onLog);
		this.evaluate = new EvalOrchestrator(this.scope, this.select, this.assert, this.gate, onLog);
	}

	/** Runs every Test, or only the one named `id`, over the sources in scope; one result per Test. */
	public readonly run = async (scope: AgentTestScope, id?: string): Promise<AgentTestResult[]> => {
		const tests = loadDefinitions(id);
		const sources = this.scope.run(scope);
		const results: AgentTestResult[] = [];
		for (const test of tests) results.push(await this.runTest(test, sources));
		return results;
	};

	/** Runs every Test, or only the one named `id`, on each of its eval folders; one result per Test. */
	public readonly eval = async (id?: string): Promise<AgentTestEvalsResult[]> => {
		const tests = loadDefinitions(id).map((test) => ({
			test,
			evals: loadEvalDefinitions(test.id)
		}));
		const results: AgentTestEvalsResult[] = [];
		for (const { test, evals } of tests) results.push(await this.evalTest(test, evals));
		return results;
	};

	/** Selects the sources one Test inspects, asserts on them, then lets the Test's gate decide whether it failed: with no gate, one failing finding fails it, and warnings alone do not. */
	private readonly runTest = async (
		test: AgentTestDefinition,
		sources: Source[]
	): Promise<AgentTestResult> => {
		this.onLog(`Test ${test.id}`);
		const selected = await this.select.run(test.select, sources, test.id);
		const findings = await this.assert.run(test.assert, test.thresholds, selected);
		return { test, ...this.gate.run(test.gate, findings) };
	};

	/** Runs one Test on each of its eval folders, one after another. */
	private readonly evalTest = async (
		test: AgentTestDefinition,
		evals: AgentTestEvalDefinition[]
	): Promise<AgentTestEvalsResult> => {
		this.onLog(`Test ${test.id}`);
		const results: AgentTestEvalResult[] = [];
		for (const definition of evals) results.push(await this.evaluate.run(test, definition));
		return { test, evals: results };
	};
}
