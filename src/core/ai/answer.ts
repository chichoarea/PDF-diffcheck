import type { ChangeItem, HistoryText } from '../report';

// What the model answered, read with care: it is asked for JSON and nothing
// else, and mostly gives that. And it is not taken at its word where the tool
// knows better: an old or a new value that was read out of the file has to be
// in what the model wrote of it.

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Where the JSON that begins at `start` ends, by its brackets; -1 where it does not. */
function endOf(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let at = start; at < text.length; at++) {
    const char = text[at]!;
    if (inString) {
      if (char === '\\') at++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return at + 1;
  }
  return -1;
}

/** So many brackets are tried before giving up: words round the answer have few. */
const MOST_STARTS = 50;

/** The entries of the answer, wherever in it they are. */
function entriesOf(text: string): unknown[] {
  const starts = [...text.matchAll(/[{[]/g)].slice(0, MOST_STARTS);
  for (const { index } of starts) {
    const end = endOf(text, index);
    if (end < 0) continue;
    try {
      const data: unknown = JSON.parse(text.slice(index, end));
      const entries = isObject(data) ? data.changes : data;
      if (Array.isArray(entries) && entries.some(isObject)) return entries;
    } catch {
      // Words in brackets: on to the next one.
    }
  }
  return [];
}

/** The longest that one of the three is. */
const MOST_LETTERS = 300;
const lineOf = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const line = value.replace(/\s+/g, ' ').trim();
  return line.length > MOST_LETTERS ? `${line.slice(0, MOST_LETTERS)}…` : line;
};

/** As two texts are the same to a reader: full-width or not, spaced or not, 1,820 or 1820. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/\s/g, '')
    .replace(/(?<=\d),(?=\d{3})/g, '')
    .toLowerCase();

/** `text` has `value` in it, and not as part of a longer number. */
function says(text: string, value: string): boolean {
  const [all, part] = [plain(text), plain(value)];
  if (part === '') return true;
  for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) {
    const begins = !/^\d/.test(part) || !/[\d.]$/.test(all.slice(0, at));
    const ends = !/\d$/.test(part) || !/^\.?\d/.test(all.slice(at + part.length));
    if (begins && ends) return true;
  }
  return false;
}

/** Longer than this, a text is told in other words, and need not be there as it is. */
const LONGEST_VALUE = 40;

/** What of the item the tool read is in what the model wrote of it, on the side where it belongs. */
function agrees(item: Read, { what, before, after }: Pick<HistoryText, 'what' | 'before' | 'after'>): boolean {
  if ((item.target !== 'text' && item.target !== 'table') || item.kind === 'moved' || (item.parts?.length ?? 0) > 1) return true;
  const holds = (side: string, value: string | null) =>
    value === null || value.length > LONGEST_VALUE || value.includes('\n') || says(`${what}|${side}`, value);
  return holds(before, item.oldValue) && holds(after, item.newValue);
}

type Read = Pick<ChangeItem, 'kind' | 'target' | 'oldValue' | 'newValue' | 'parts'>;

/**
 * What the model wrote, by the number of the change; `asked`: those it was
 * asked about, by theirs. One it left out, or wrote nothing of, is not there.
 */
export function readAnswer(text: string, asked: ReadonlyMap<number, Read>): Map<number, HistoryText> {
  const read = new Map<number, HistoryText>();
  for (const entry of entriesOf(text)) {
    if (!isObject(entry)) continue;
    const no = Number(entry.no);
    const item = asked.get(no);
    if (!item || read.has(no)) continue;
    const written = { what: lineOf(entry.what), before: lineOf(entry.before), after: lineOf(entry.after) };
    if (written.what === '' && written.before === '' && written.after === '') continue;
    read.set(no, { ...written, by: entry.sure === true && agrees(item, written) ? 'ai' : 'unsure' });
  }
  return read;
}
