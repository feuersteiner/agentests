import type { AssertOrchestrator } from '../assert/index.ts';
import type { GateOrchestrator } from '../gate/index.ts';
import { EVAL_FILE } from '../loader/index.ts';
import type { AgentTestDefinition } from '../loader/types.ts';
import type { ScopeOrchestrator } from '../scope/index.ts';
import type { SelectOrchestrator } from '../select/index.ts';
import type { AgentTestLogListener } from '../types.ts';
import type { AgentTestEvalDefinition, AgentTestEvalResult, AgentTestOutcome } from './types.ts';

/** Runs a Test with an eval folder as the root and compares its actual and expected outcomes, giving `onLog` its progress lines. */
export class EvalOrchestrator {
	constructor(
		private readonly scope: ScopeOrchestrator,
		private readonly select: SelectOrchestrator,
		private readonly assert: AssertOrchestrator,
		private readonly gate: GateOrchestrator,
		private readonly onLog: AgentTestLogListener = () => undefined
	) {}

	/** The eval with its actual outcome (`skip` when nothing is selected, `fail` when the Test's gate fails it, which with no gate is on a failing finding, else `pass`, warnings or not), whether it matches the expected outcome, and findings, settled by the gate, warnings included. */
	public readonly run = async (
		test: AgentTestDefinition,
		definition: AgentTestEvalDefinition
	): Promise<AgentTestEvalResult> => {
		this.onLog(`Eval ${definition.id}`);
		const sources = this.scope
			.runFolder(definition.root)
			.filter((source) => source.path !== EVAL_FILE);
		const selected = await this.select.run(test.select, sources, test.id);
		const { failed, findings } = this.gate.run(
			test.gate,
			selected.length ? await this.assert.run(test.assert, test.thresholds, selected) : []
		);
		const actual: AgentTestOutcome = !selected.length ? 'skip' : failed ? 'fail' : 'pass';
		const matches = actual === definition.expect;
		const warnings = findings.filter(({ outcome }) => outcome === 'warn').length;
		this.onLog(
			`${matches ? '✓' : '✗'} Expected ${definition.expect}, got ${actual}${warnings ? `, ${warnings} warning(s)` : ''}`
		);
		return { eval: definition, actual, matches, findings };
	};
}
