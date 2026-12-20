// A table of contents joins each heading to its page number with a row of
// dots. In a list of changes dozens of them say nothing, and push the words
// that matter out of sight; so a row of them is written as one 「…」. Only
// what the list and the CSV show: the Report keeps the text as it is.

const DOT = '[.．・･·‥…⋯]';
/** Four dots or more, with at most one space between two of them. */
const ROW = new RegExp(`${DOT}(?:[ \\u3000]?${DOT}){3,}`, 'gu');

/** The text with every row of leader dots in it written as one 「…」. */
export function shortenLeaders(text: string): string {
  return text.replace(ROW, '…');
}
