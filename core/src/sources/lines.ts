/** Any line ending: `\r\n`, `\n`, or a lone `\r`. */
const LINE_ENDING = /\r\n|\r|\n/;

/**
 * The lines of a text, in order and without their endings. A final line ending adds no line, so
 * empty text has none and a last line without an ending still counts; blank lines are kept.
 */
export const toLines = (text: string): string[] => {
	if (!text) return [];
	const lines = text.split(LINE_ENDING);
	if (/[\r\n]$/.test(text)) lines.pop();
	return lines;
};
