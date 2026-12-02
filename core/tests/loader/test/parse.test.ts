import { describe, expect, test } from 'bun:test';
import { parseTest } from '../../../src/loader/index.ts';

const FULL = `version: 1
id: no-todo
title: No TODO
description: Source files hold no TODO comments.
thresholds:
  warn: 0.1
  fail: 0.9
select:
  glob:
    - src/**/*.ts
    - lib/**/*.ts
  grep: TODO
  decide: Is this production code?
assert:
  - id: no-todo
    description: The file holds no TODO.
    error: Remove the TODO.
    grep:
      - TODO
      - FIXME
    each: file
`;

/** The lines of the error parseTest throws for the text, sorted; empty when it parses. */
const problemsOf = (text: string): string[] => {
	try {
		parseTest(text);
		return [];
	} catch (error) {
		return (error as Error).message.split('\n').sort();
	}
};

describe('parseTest', () => {
	test('a full valid test.yaml gives the Test definition, with no defaults added', () => {
		expect(parseTest(FULL)).toStrictEqual({
			version: 1,
			id: 'no-todo',
			title: 'No TODO',
			description: 'Source files hold no TODO comments.',
			thresholds: { warn: 0.1, fail: 0.9 },
			select: {
				glob: ['src/**/*.ts', 'lib/**/*.ts'],
				grep: 'TODO',
				decide: 'Is this production code?'
			},
			assert: [
				{
					id: 'no-todo',
					description: 'The file holds no TODO.',
					error: 'Remove the TODO.',
					grep: ['TODO', 'FIXME'],
					each: 'file'
				}
			]
		});
	});

	test('a select written as a list of selectors, as in the issue, gives each selector with its id, in order', () => {
		const text = FULL.replace(
			'select:\n  glob:\n    - src/**/*.ts\n    - lib/**/*.ts\n  grep: TODO\n  decide: Is this production code?\n',
			"select:\n  - id: content\n    glob: 'content/**/*.md'\n  - id: emails\n    glob: 'emails/**/*.md'\n"
		);
		expect(parseTest(text).select).toStrictEqual([
			{ id: 'content', glob: 'content/**/*.md' },
			{ id: 'emails', glob: 'emails/**/*.md' }
		]);
	});

	test('a test.yaml without thresholds gets the default warn 0.25 and fail 0.75', () => {
		const text = FULL.replace('thresholds:\n  warn: 0.1\n  fail: 0.9\n', '');
		expect(parseTest(text).thresholds).toStrictEqual({ warn: 0.25, fail: 0.75 });
	});

	test('a test.yaml whose only fail is below the default warn names that default', () => {
		const text = FULL.replace(
			'thresholds:\n  warn: 0.1\n  fail: 0.9\n',
			'thresholds:\n  fail: 0.2\n'
		);
		expect(problemsOf(text)).toEqual([
			'thresholds.fail: Must not be below warn, which defaults to 0.25; set warn too'
		]);
	});

	test('assumes on the Test and on an assertion is read as text, a block scalar included', () => {
		const text = FULL.replace(
			'description: Source files hold no TODO comments.\n',
			'description: Source files hold no TODO comments.\nassumes: |\n  The team ships from main.\n  TODOs track nothing.\n'
		).replace(
			'    error: Remove the TODO.\n',
			'    error: Remove the TODO.\n    assumes: Work is tracked in the issue tracker.\n'
		);
		const definition = parseTest(text);
		expect(definition.assumes).toBe('The team ships from main.\nTODOs track nothing.\n');
		expect(definition.assert[0]!.assumes).toBe('Work is tracked in the issue tracker.');
	});

	test('an assertion without each in the text judges line by line', () => {
		const text = FULL.replace('    each: file\n', '');
		expect(parseTest(text).assert[0]!.each).toBe('line');
	});

	test('each with a value it does not take is rejected, naming line and file', () => {
		const text = FULL.replace('    each: file\n', '    each: lines\n');
		expect(problemsOf(text)).toEqual(['assert.0.each: Expected line or file']);
	});

	test('a test.yaml without assumes gives a Test without it', () => {
		const definition = parseTest(FULL);
		expect('assumes' in definition).toBe(false);
		expect('assumes' in definition.assert[0]!).toBe(false);
	});

	test.each([
		['empty', "assumes: ''\n", 'assumes: Must not be blank'],
		['missing its value', 'assumes:\n', 'assumes: Invalid input: expected string, received null']
	])('assumes in the text %s is rejected', (_name, line, problem) => {
		const text = FULL.replace('assert:\n', `${line}assert:\n`);
		expect(problemsOf(text)).toEqual([problem]);
	});

	test.each([
		['empty', ''],
		['whitespace only', '  \n\t\n'],
		['a comment only', '# nothing here\n']
	])('blank test.yaml text (%s) is rejected', (_name, text) => {
		expect(() => parseTest(text)).toThrow();
	});

	test('a version newer than supported in the text says to upgrade agentests', () => {
		expect(() => parseTest(FULL.replace('version: 1', 'version: 2'))).toThrow('upgrade agentests');
	});

	test.each([
		['0', 'version: Must be at least 1, e.g. `version: 1`'],
		['-1', 'version: Must be at least 1, e.g. `version: 1`'],
		["'1'", 'version: Required as an integer, e.g. `version: 1`'],
		['1.5', 'version: Required as an integer, e.g. `version: 1`'],
		['null', 'version: Required as an integer, e.g. `version: 1`']
	])('version: %s in the text is rejected alone', (written, problem) => {
		expect(problemsOf(FULL.replace('version: 1', `version: ${written}`))).toEqual([problem]);
	});

	test('version: 1.0 in the text is the number 1 and is accepted', () => {
		expect(problemsOf(FULL.replace('version: 1', 'version: 1.0'))).toEqual([]);
	});

	test('problems in the text are all reported, one per line, as path: message', () => {
		const text = FULL.replace('id: no-todo\ntitle', 'id: No_Todo\ntitle').replace(
			'description: Source files hold no TODO comments.',
			'description: Source files hold no TODO comments.\nowner: me'
		);
		expect(problemsOf(text)).toEqual([
			'id: Expected a lowercase kebab-case id',
			'owner: Unknown field'
		]);
	});
});
