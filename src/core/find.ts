import type { PageText } from './engine';
import type { Rect } from './geometry';
import { CIRCLED, normalizeString } from './normalize';
import { flowRuns, isCjk, lieOf, partOf, type FlowRun } from './flow/runs';

// Finding words on the pages, whether they changed or not. Pure: from the
// text runs of a page, in the order the file has them. A word may run over
// several of them, and over the end of a line.

/** From something to something, X2–X3, 5〜10, by whatever dash it is written; ー is one only between two of these, as a Japanese keyboard types it. */
const DASH = /[‐‑‒–—―−~〜]|(?<=[0-9a-z])ー(?=[0-9a-z])/gu;

/**
 * Text as a search compares it: full-width and half-width forms alike
 * (NFKC), capitals and small letters alike, every dash alike, and without
 * white space, which a PDF often puts between the letters of a word.
 */
export function searchKey(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '').replace(DASH, '-');
}

/** What is looked for: its key, and where in it there is a space between two Latin words. */
export interface Query {
  key: string;
  spaces: readonly number[];
}

/** As searchKey, but read as the text of a page is: ① is another thing than 1, and ½ is 1/2. */
const keyOf = (text: string) => normalizeString(text).toLowerCase().replace(/\s+/gu, '').replace(DASH, '-');

const LATIN = /[0-9a-z]/;
const DIGIT = /[0-9]/;
const LETTER = /[a-z]/;

/** Null for nothing but spaces. */
export function queryOf(text: string): Query | null {
  const key = keyOf(text);
  if (key === '') return null;
  const spaces: number[] = [];
  let at = 0;
  for (const word of text.trim().split(/\s+/u)) {
    if (at > 0 && LATIN.test(key[at - 1] ?? '') && LATIN.test(key[at] ?? '')) spaces.push(at);
    at += keyOf(word).length;
  }
  return { key, spaces };
}

/** A page made ready to be searched. */
export interface FindPage {
  /** All it says, as a search compares it; '' where it has no text. */
  key: string;
  runs: readonly FlowRun[];
  /** How it reads; and, where words are divided at the end of a line (「amend-」, 「ment」), how it reads with those put together. */
  readings: readonly Reading[];
}

interface Reading {
  key: string;
  /** For each letter of the key: the run it is in, and its place there. */
  runOf: Uint32Array;
  letterOf: Uint32Array;
  /** Before this letter there is a space, or a new line. */
  spaced: Uint8Array;
  /** …or the text that ends there does not go on with it. */
  ends: Uint8Array;
}

// Runs beside each other are one text as long as no more than this is between
// them, in heights of a line; Japanese and Chinese are spread out in titles.
const GAP = 1;
const GAP_CJK = 2.5;
/** …and one by one further still: 「四　輪　事　業」 in the head of a table. */
const GAP_SPREAD = 5;
/** Figures, only where they touch: 「910」 and 「1820」 beside each other are two. */
const GAP_DIGITS = 0.25;
/** Less than this between two runs is no space between two words. */
const SPACE = 0.12;
/** The next line of a text begins no further back than this from where the last run began: a long line, in small print. */
const LINE = 120;

/** How the text goes on from one run to the next: at once, after a space (or on the next line), or not. */
function join(a: FlowRun, b: FlowRun): 'on' | 'spaced' | 'below' | null {
  const [from, to] = [lieOf(a), lieOf(b)];
  if (from.turn !== to.turn) return null;
  const line = Math.max(from.thick, to.thick);
  const [left, right] = [a.text.at(-1) ?? '', b.text[0] ?? ''];
  const figures = DIGIT.test(left) && DIGIT.test(right);
  if (Math.abs(from.across - to.across) <= 0.5 * Math.min(from.thick, to.thick)) {
    const gap = (to.start - from.end) / line;
    const spread = a.text.length === 1 && b.text.length === 1;
    const most = figures ? GAP_DIGITS : isCjk(left) && isCjk(right) ? (spread ? GAP_SPREAD : GAP_CJK) : GAP;
    if (gap < -0.5 || gap > most) return null;
    return gap > SPACE || a.spaceAfter || b.spaceBefore ? 'spaced' : 'on';
  }
  // The next line of the same text: right under this one, and as large.
  const down = (to.across - from.across) / line;
  const alike = Math.min(from.thick, to.thick) / line > 0.75;
  const under = to.start < from.end && to.end > from.start - LINE * line;
  return !figures && alike && under && down > 0.6 && down <= 2.4 ? 'below' : null;
}

export function findPage(texts: readonly PageText[]): FindPage {
  const runs = flowRuns(texts, 0).filter((run) => run.text !== '').map((run) => (run.edges ? run : { ...run, edges: edgesOf(run.text) }));
  const joins = runs.map((run, n) => (n > 0 ? join(runs[n - 1]!, run) : null));
  const divided = (n: number) => joins[n] === 'below' && DIVIDED.test(runs[n - 1]!.text) && /^\p{Ll}/u.test(runs[n]!.text);
  const asWritten = read(runs, joins, () => false);
  return { key: asWritten.key, runs, readings: runs.some((_, n) => divided(n)) ? [asWritten, read(runs, joins, divided)] : [asWritten] };
}

const DIVIDED = /\p{L}[-\u00ad\u2010]$/u;

/** `divided`: the run goes on with the word the one before it ends in, whose hyphen is left out. */
function read(runs: readonly FlowRun[], joins: readonly ReturnType<typeof join>[], divided: (n: number) => boolean): Reading {
  const letters: string[] = [];
  const runOf: number[] = [];
  const letterOf: number[] = [];
  const spaced: number[] = [];
  const ends: number[] = [];
  runs.forEach((run, n) => {
    let [space, end] = [joins[n] !== 'on' && !divided(n), joins[n] === null];
    const length = n + 1 < runs.length && divided(n + 1) ? run.text.length - 1 : run.text.length;
    for (let at = 0; at < length; at++) {
      const char = run.text[at]!;
      if (char.trim() === '') {
        space = true;
        continue;
      }
      const small = char.toLowerCase();
      letters.push(small.length === 1 ? small : char);
      runOf.push(n);
      letterOf.push(at);
      spaced.push(space ? 1 : 0);
      ends.push(end ? 1 : 0);
      [space, end] = [false, false];
    }
  });
  return {
    key: letters.join('').replace(DASH, '-'),
    runOf: Uint32Array.from(runOf),
    letterOf: Uint32Array.from(letterOf),
    spaced: Uint8Array.from(spaced),
    ends: Uint8Array.from(ends),
  };
}

/** Where the words are on a page: each time, the boxes they take, one for each run they are in. */
export function findIn({ runs, readings }: FindPage, query: Query): Rect[][] {
  const all = readings.flatMap((reading) => placesIn(runs, reading, query));
  if (readings.length > 1) all.sort((a, b) => a.run - b.run || a.letter - b.letter);
  // The same text may be there twice: painted again for bold, or under what
  // is shown, as it was read from a scan or written before. Each is held
  // against those near it alone: a figure is on a dense drawing ten thousand times.
  const cell = all.reduce((most, { boxes: [box] }) => Math.max(most, Math.min(box!.width, box!.height) / 2), 1);
  const near = new Map<string, Rect[]>();
  return all
    .map(({ boxes }) => boxes)
    .filter(([first]) => {
      const { x, y } = first!;
      const [column, row] = [Math.floor(x / cell), Math.floor(y / cell)];
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          if (near.get(`${column + i} ${row + j}`)?.some((other) => isSame(other, first!))) return false;
        }
      }
      const own = `${column} ${row}`;
      const there = near.get(own);
      if (there) there.push(first!);
      else near.set(own, [first!]);
      return true;
    });
}

/** Each place with where it begins: the run, and the letter in it. */
function placesIn(runs: readonly FlowRun[], reading: Reading, { key, spaces }: Query) {
  const found: { run: number; letter: number; boxes: Rect[] }[] = [];
  const { runOf, letterOf, spaced, ends } = reading;
  for (let at = reading.key.indexOf(key); at >= 0; ) {
    const end = at + key.length;
    const whole = !ends.subarray(at + 1, end).includes(1) && spaces.every((n) => spaced[at + n] === 1) && (isWhole(at, end) || !hasGap(at, end));
    if (whole) {
      const boxes: Rect[] = [];
      for (let from = at; from < end; ) {
        let to = from + 1;
        while (to < end && runOf[to] === runOf[from]) to++;
        boxes.push(partOf(runs[runOf[from]!]!, letterOf[from]!, letterOf[to - 1]! + 1));
        from = to;
      }
      found.push({ run: runOf[at]!, letter: letterOf[at]!, boxes });
    }
    at = reading.key.indexOf(key, whole ? end : at + 1);
  }
  return found;

  /** Two words of the page are taken for one where no space was typed: 「CH 2700」 for "CH2700"… */
  function hasGap(at: number, end: number): boolean {
    for (let n = at + 1; n < end; n++) if (spaced[n] === 1 && isSameKind(reading.key[n - 1]!, reading.key[n]!) && !spaces.includes(n - at)) return true;
    return false;
  }
  /** …but not a part of a word with the one beside it: "documents" is not in 「document summary」. */
  function isWhole(at: number, end: number): boolean {
    const isCut = (n: number) => n > 0 && n < reading.key.length && spaced[n] !== 1 && isSameKind(reading.key[n - 1]!, reading.key[n]!);
    return !isCut(at) && !isCut(end);
  }
}

const isSameKind = (a: string, b: string) => (DIGIT.test(a) && DIGIT.test(b)) || (LETTER.test(a) && LETTER.test(b));

/** Less than half a letter apart. */
function isSame(a: Rect, b: Rect): boolean {
  const half = Math.min(a.width, a.height) / 2;
  return Math.abs(a.x - b.x) < half && Math.abs(a.y - b.y) < half;
}

/** A drawing has its texts in any order: from the top down, and from left to right in a row `row` points high. */
export function inRows(found: readonly Rect[][], row = 12): Rect[][] {
  const rowOf = ([box]: readonly Rect[]) => Math.round((box!.y + box!.height / 2) / row);
  return [...found].sort((a, b) => rowOf(a) - rowOf(b) || a[0]!.x - b[0]!.x);
}

// How wide the letters are in most fonts without serifs, in thousandths of
// their size: where in a line a word is, when the file does not say.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // space … /
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, // 0 … ?
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, // @ … O
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, // P … _
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, // ` … o
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, // p … ~
];

function edgesOf(text: string): number[] {
  const edges = [0];
  for (const char of text) {
    const width = isCjk(char) || CIRCLED.includes(char) ? 1000 : (WIDTHS[char.charCodeAt(0) - 32] ?? 556);
    for (let n = 0; n < char.length; n++) edges.push(edges.at(-1)! + width / char.length);
  }
  const whole = edges.at(-1)!;
  return edges.map((edge) => edge / whole);
}
