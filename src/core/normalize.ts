import type { RawText } from './engine';
import type { Rect } from './geometry';
import type { NormalizeParams } from './params';

/** A run of text in canonical form: what align and diff work on. */
export interface TextEntity {
  /** As normalizeString has it: NFKC, whitespace collapsed. */
  text: string;
  /** Start of the baseline, page points, origin top-left. */
  x: number;
  y: number;
  bbox: Rect;
  /** Degrees, in (-180, 180]. */
  angle: number;
  size: number;
}

// Kana, ideographs and the punctuation that goes with them.
const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff]';
const SPREAD = new RegExp(`(?<=${CJK}) | (?=${CJK})`, 'gu');

// A TrueType font embedded as "symbolic" keeps its characters at U+F000 plus
// their code, and that is how they come out of the file: a plus sign as
// U+F02B. For the printable ASCII codes the character is, in an ordinary
// font, the ASCII one. (In a font of pictures it is not; such text cannot be
// read either way, and it is still the same in both files.)
const SYMBOLIC = /[\uf021-\uf07e]/gu;

/**
 * The numbers in circles, each at its own place: from 0 to 50. NFKC would
 * make plain figures of them, and those say another thing: 「⑦层」, the seventh
 * layer of the ground, is not 「7层」, seven storeys.
 */
export const CIRCLED = '⓪①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿';
const FOLDED = new RegExp(`[^${CIRCLED}]+`, 'gu');

/** Between a number and a fraction written as one character, 「5½」: that is 5 1/2, not 51/2. */
const BEFORE_FRACTION = /(?<=\p{Nd})(?=[\u00bc-\u00be\u2150-\u215f\u2189])/gu;
/** What NFKC has in a fraction for the stroke. */
const FRACTION_SLASH = /\u2044/gu;

/**
 * NFKC (but for the numbers in circles), whitespace collapsed. A space next
 * to a Japanese character is dropped: such text is not written with spaces
 * between words, so there a space only spreads a label out (and differently
 * from edition to edition).
 */
export function normalizeString(value: string): string {
  return value
    .replace(SYMBOLIC, (char) => String.fromCharCode(char.charCodeAt(0) - 0xf000))
    .replace(BEFORE_FRACTION, ' ')
    .replace(FOLDED, (part) => part.normalize('NFKC'))
    .replace(FRACTION_SLASH, '/')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(SPREAD, '');
}

// 1/1000 pt is far below anything visible; it only removes float noise.
const round = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

function normalizeAngle(degrees: number): number {
  let a = degrees % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return round(a);
}

/** A run and where it lies along its own baseline. */
interface Placed {
  entity: TextEntity;
  /** 0, 1, 2 or 3 quarter turns; -1 for text at any other angle. */
  turn: number;
  /** Along the baseline: where the run starts and how far its box reaches. */
  start: number;
  end: number;
  /** Across the baseline. */
  line: number;
}

function place(entity: TextEntity): Placed {
  const quarter = entity.angle / 90;
  const whole = Math.round(quarter);
  const turn = Math.abs(quarter - whole) < 0.01 ? ((whole % 4) + 4) % 4 : -1;
  const { x, y, bbox } = entity;
  switch (turn) {
    case 0: // left to right
      return { entity, turn, start: x, end: bbox.x + bbox.width, line: y };
    case 1: // down the page
      return { entity, turn, start: y, end: bbox.y + bbox.height, line: -x };
    case 2: // right to left
      return { entity, turn, start: -x, end: -bbox.x, line: -y };
    case 3: // up the page
      return { entity, turn, start: -y, end: -bbox.y, line: x };
    default:
      return { entity, turn, start: 0, end: 0, line: 0 };
  }
}

const unionBox = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: round(Math.max(a.x + a.width, b.x + b.width) - x),
    height: round(Math.max(a.y + a.height, b.y + b.height) - y),
  };
};

/**
 * Runs that follow one another on a baseline become one text. How a text was
 * cut into runs is the writing software's business and changes from one
 * export to the next; what is compared is the text.
 *
 * Only the gap decides. The runs of spaces an engine reports between two
 * runs say nothing: pdf.js puts one between any two runs on a line, however
 * far apart, so a label spread over its cell stays in pieces — it cannot be
 * told from two columns of a table.
 */
function joinRuns(entities: readonly TextEntity[], params: NormalizeParams): TextEntity[] {
  const out: TextEntity[] = [];
  const placed: Placed[] = [];
  for (const entity of entities) {
    const p = place(entity);
    if (p.turn < 0) out.push(entity); // slanted text is left as it is
    else placed.push(p);
  }
  placed.sort((a, b) => a.turn - b.turn || a.line - b.line || a.start - b.start);

  // Each run goes on the end of the text it continues, if there is one among
  // those still open: the ones on about the same line.
  let open: Placed[] = [];
  const texts: Placed[] = [];
  for (const run of placed) {
    const size = run.entity.size;
    open = open.filter(
      (p) =>
        p.turn === run.turn &&
        run.line - p.line <= params.lineTolerance * Math.max(size, p.entity.size),
    );
    let before: Placed | null = null;
    for (const p of open) {
      if (Math.abs(p.entity.size - size) > 0.02 * Math.max(p.entity.size, size)) continue;
      if (run.start - p.end > params.mergeGap * size) continue;
      // Starting inside the first half of the other: written over it, not after it.
      if (run.start < (p.start + p.end) / 2) continue;
      if (!before || p.end > before.end) before = p;
    }
    if (!before) {
      const fresh: Placed = { ...run, entity: { ...run.entity } };
      open.push(fresh);
      texts.push(fresh);
      continue;
    }
    const space = run.start - before.end > params.spaceGap * size ? ' ' : '';
    before.entity.text = normalizeString(before.entity.text + space + run.entity.text);
    before.entity.bbox = unionBox(before.entity.bbox, run.entity.bbox);
    before.end = Math.max(before.end, run.end);
  }
  for (const p of texts) out.push(p.entity);
  return out;
}

export function normalizeTexts(raw: readonly RawText[], params: NormalizeParams): TextEntity[] {
  const runs: TextEntity[] = [];
  const whole: TextEntity[] = [];
  for (const item of raw) {
    const text = normalizeString(item.str);
    if (text === '') continue;
    (item.whole ? whole : runs).push({
      text,
      x: round(item.x),
      y: round(item.y),
      bbox: {
        x: round(item.bbox.x),
        y: round(item.bbox.y),
        width: round(item.bbox.width),
        height: round(item.bbox.height),
      },
      angle: normalizeAngle(item.angle),
      size: round(item.size),
    });
  }
  const out = [...joinRuns(runs, params), ...whole];
  // Canonical order: a re-export that only reorders the content stream must
  // give the same entities in the same order.
  out.sort(
    (a, b) => a.y - b.y || a.x - b.x || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0),
  );
  return out;
}
