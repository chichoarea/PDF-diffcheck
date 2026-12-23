import type { StrokeChange } from './diffStrokes';
import { liesIn, type Rect } from './geometry';
import type { PipelineParams, TableParams } from './params';
import type { StrokeEntity } from './strokes';

/** A piece of text, as far as a line under it goes. */
export interface Underlined {
  bbox: Rect;
  size: number;
}

/** A level line: how far down it is, and from where to where across; or a plumb one, the other way round. */
export interface StraightLine {
  at: number;
  from: number;
  to: number;
}

const bottomOf = ({ bbox }: Underlined) => bbox.y + bbox.height;

/**
 * Whether a level line is right under text (see TableParams.underline), about
 * as wide as it and mostly under it, and goes neither from one plumb line to
 * another nor past one: the text is underlined (a figure marked as changed,
 * 「△」 and 「1,434」 together). Else it is a rule of a table, or what a
 * dimension measures.
 */
export function underlines(
  { at, from, to }: StraightLine,
  texts: readonly Underlined[],
  plumb: readonly StraightLine[],
  { underline, join }: Pick<TableParams, 'underline' | 'join'>,
): boolean {
  const met = plumb.filter((other) => at >= other.from - join && at <= other.to + join).map((other) => other.at);
  const meets = (x: number) => met.some((one) => Math.abs(one - x) <= join);
  if (meets(from) && meets(to)) return false;
  if (met.some((one) => one > from + join && one < to - join)) return false;
  const over = texts.filter(
    (text) => Math.abs(at - bottomOf(text)) <= underline * text.size && text.bbox.x < to && text.bbox.x + text.bbox.width > from,
  );
  if (over.length === 0) return false;
  const size = Math.max(...over.map((text) => text.size));
  const left = Math.min(...over.map(({ bbox }) => bbox.x));
  const right = Math.max(...over.map(({ bbox }) => bbox.x + bbox.width));
  if (from < left - size || to > right + size) return false;
  const under = over.reduce((sum, { bbox }) => sum + Math.min(to, bbox.x + bbox.width) - Math.max(from, bbox.x), 0);
  return under >= (to - from) / 2;
}

/** The text an item is told of already, in one frame with the lines. */
export interface ToldText {
  /** On the old page: text that says something else now, or is not there any more. */
  old: readonly Underlined[];
  /** On the new one: text that said something else, or is new. */
  new: readonly Underlined[];
  /** Text that only moved: where it was, and where it is. */
  moved: readonly (readonly [Underlined, Underlined])[];
}

/** Tells of a place down the page which of the texts a line there could be under: quick, however many there are. */
function finder(texts: readonly Underlined[], reach: number) {
  const sorted = [...texts].sort((a, b) => bottomOf(a) - bottomOf(b));
  const most = texts.reduce((size, text) => Math.max(size, text.size), 0) * reach;
  return (at: number): Underlined[] => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (bottomOf(sorted[middle]!) < at - most) low = middle + 1;
      else high = middle;
    }
    let end = low;
    while (end < sorted.length && bottomOf(sorted[end]!) <= at + most) end++;
    return sorted.slice(low, end);
  };
}

/**
 * The changes of lines without those under text that an item tells of: a
 * figure that was corrected, and underlined to show it, is one change; so is
 * a word put in, or moved, with the line under it. Under text that says what
 * it said, a line put in or taken out is a change of its own. `strokes` are
 * all there are on either page, in the frame of the changes.
 */
export function withoutUnderlines(
  changes: readonly StrokeChange[],
  told: ToldText,
  strokes: { old: readonly StrokeEntity[]; new: readonly StrokeEntity[] },
  params: PipelineParams,
): StrokeChange[] {
  if (told.old.length === 0 && told.new.length === 0 && told.moved.length === 0) return [...changes];
  const { straight, underline, minRule } = params.tables;
  const levelOf = (pts: readonly number[] | null): StraightLine | null => {
    if (pts?.length !== 4) return null;
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    return Math.abs(y1 - y0) > straight ? null : { at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) };
  };
  /** Whether a line of one of the pages is under one of these texts of it. */
  const pageOf = (all: readonly StrokeEntity[]) => {
    // Only asked for once a line is where one under a text would be.
    let plumb: StraightLine[] | null = null;
    return (line: StraightLine | null, texts: readonly Underlined[]) => {
      if (line === null || texts.length === 0) return false;
      plumb ??= all.flatMap(({ kind, pts }) => {
        const [x0, y0, x1, y1] = pts as [number, number, number, number];
        const upright = kind === 'line' && Math.abs(x1 - x0) <= straight && Math.abs(y1 - y0) >= minRule;
        return upright ? [{ at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) }] : [];
      });
      return underlines(line, texts, plumb, params.tables);
    };
  };
  const under = { was: pageOf(strokes.old), now: pageOf(strokes.new) };
  /** What is told with the text it is under, on one of the pages. */
  const toldOn = (side: 'was' | 'now', texts: readonly Underlined[]): ReadonlySet<readonly number[]> => {
    const near = finder(texts, underline);
    const lines = changes.flatMap(({ kind, [side]: pts }) => (kind !== 'changed' && pts ? [pts] : []));
    const out = new Set<readonly number[]>();
    const strips: Rect[] = [];
    for (const pts of lines) {
      const line = levelOf(pts);
      if (!line || !under[side](line, near(line.at))) continue;
      out.add(pts);
      strips.push({ x: line.from, y: line.at, width: line.to - line.from, height: 0 });
    }
    // Drawn as a thin box: its ends, which may be under nothing.
    if (strips.length > 0) for (const pts of lines) if (strips.some((strip) => liesIn(strip, pts, straight))) out.add(pts);
    return out;
  };
  const [gone, come] = [toldOn('was', told.old), toldOn('now', told.new)];
  return changes.flatMap((change): StrokeChange[] => {
    if (change.kind === 'changed') return [change];
    const [from, to] = [levelOf(change.was), levelOf(change.now)];
    if (from && to && told.moved.some(([a, b]) => under.was(from, [a]) && under.now(to, [b]))) return [];
    const was = change.was && gone.has(change.was) ? null : change.was;
    const now = change.now && come.has(change.now) ? null : change.now;
    if (was === change.was && now === change.now) return [change];
    if (was) return [{ ...change, kind: 'removed', was, now: null }];
    return now ? [{ ...change, kind: 'added', was: null, now }] : [];
  });
}
