import { describe, expect, test } from 'bun:test';
import { toLines } from '../../src/sources/index.ts';

describe('toLines', () => {
	test.each<[string, string, string[]]>([
		['empty text', '', []],
		['one line without an ending', 'a', ['a']],
		['one line with an ending', 'a\n', ['a']],
		['a last line without an ending', 'a\nb', ['a', 'b']],
		['CRLF endings', 'a\r\nb\r\n', ['a', 'b']],
		['lone CR endings', 'a\rb\r', ['a', 'b']],
		['mixed endings', 'a\r\nb\nc\rd', ['a', 'b', 'c', 'd']],
		['a line ending alone', '\n', ['']],
		['blank and whitespace-only lines, kept', 'a\n\n  \n\t\nb\n', ['a', '', '  ', '\t', 'b']],
		['two final line endings', 'a\n\n', ['a', '']],
		['whitespace inside a line, kept', '  a b  \n', ['  a b  ']]
	])('splits %s', (_name, text, lines) => {
		expect(toLines(text)).toEqual(lines);
	});

	test('a very long line stays one line, whole', () => {
		const line = 'x'.repeat(100_000);
		expect(toLines(`${line}\nshort\n`)).toEqual([line, 'short']);
	});

	test('a CR before LF is one line ending, not two', () => {
		expect(toLines('a\r\n\r\nb')).toEqual(['a', '', 'b']);
	});
});
