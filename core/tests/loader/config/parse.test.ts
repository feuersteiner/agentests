import { describe, expect, test } from 'bun:test';
import { parseConfig } from '../../../src/loader/index.ts';
import { validConfig } from '../../helpers/fixtures.ts';

/** The fixture config as YAML text, without an `ignore` field. */
const CONFIG_WITHOUT_IGNORE = `decision:
  api: openai
  url: https://decision.invalid/v1
  model: test-decision
  apiKeyEnv: DECISION_KEY
reasoning:
  api: openai
  url: https://reasoning.invalid/v1
  model: test-reasoning
  apiKeyEnv: REASONING_KEY
`;

describe('parseConfig', () => {
	test('a valid config parses and gets the default ignore list', () => {
		expect(parseConfig(CONFIG_WITHOUT_IGNORE)).toEqual(
			validConfig({ ignore: ['**/.git', '**/.agents', '**/node_modules'] })
		);
	});

	test.each([
		['a list of globs', 'ignore:\n  - dist/**\n  - "*.log"\n', ['dist/**', '*.log']],
		['an empty list', 'ignore: []\n', []]
	])('a given ignore replaces the default: %s', (_name, ignoreYaml, expected) => {
		expect(parseConfig(ignoreYaml + CONFIG_WITHOUT_IGNORE).ignore).toEqual(expected);
	});

	test('a config that still sets the select and assert thresholds is rejected', () => {
		const yaml = `${CONFIG_WITHOUT_IGNORE}select:\n  threshold: 0.5\nassert:\n  threshold: 0.5\n`;
		expect(() => parseConfig(yaml)).toThrow(
			'select: No longer supported; the config takes no threshold, so remove this section\n' +
				'assert: No longer supported; the config takes no threshold, so remove this section'
		);
	});
});
