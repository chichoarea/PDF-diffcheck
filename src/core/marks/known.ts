import { containsPoint, liesIn, type Rect } from '../geometry';
import type { MarkParams } from '../params';
import { sameColour } from '../colour';
import { strokeBounds, type StrokeEntity } from '../strokes';
import type { Known } from '../report';
import { insideOf, isWorded, legendOf, tagsBeside, type LegendMark, type MarkSheet } from './legend';
import { boundsOf, drawnOn, indexLines, inkOf, isDrawnIn, laidIn, lengthOf, middleOf, pointsAlong, sizeOf, slackOf, TURNS, type LineIndex, type Turn } from './shape';

// Of lines that changed, the tool knows which, and mostly not what they are.
// What it can say of them without being in any doubt is told here, and
// nothing that is a guess: which mark was put in the place of which, where
// the sheet itself says what they are (see legend.ts); that the same lines
// went elsewhere, and how far, or are drawn with another pen; that a leader
// went with its note. All else is left for someone who can look at it.

/** The lines that changed at one place, as they were and as they are, in the coordinates of the new page. */
export interface Changed {
  kind: 'added' | 'removed' | 'changed' | 'moved';
  was: readonly (readonly number[])[];
  now: readonly (readonly number[])[];
}

/** A text that was put in, taken out or moved, and where it was and is, in the coordinates of the new page. */
export interface NoteThere {
  kind: 'added' | 'removed' | 'moved' | 'changed';
  text: string;
  old: Rect | null;
  new: Rect | null;
  size: number;
}

/** A sheet to tell the changes on, its legend and its lines read when they are first asked for. */
export interface ReadSheet extends MarkSheet {
  legend: () => readonly LegendMark[];
  index: () => LineIndex;
  /** How many times as wide the pen of a mark is on the sheet as in the legend, for each that is drawn there. */
  pens: () => readonly { mark: LegendMark; ratio: number }[];
}

/** Two colours no further apart than this are one (see sameColour). */
const SAME_COLOUR = 5;

const rounded = (v: number) => Math.round(v * 100) / 100 || 0;

const once = <T,>(read: () => T): (() => T) => {
  let kept: { value: T } | null = null;
  return () => (kept ??= { value: read() }).value;
};

const penWidth = ({ lines }: LegendMark) => Math.max(...lines.map(({ width }) => width));

/** So many lines of a mark are looked for on a sheet, and no more. */
const MOST_LINES = 40;

/** `legend`: the sheet as it lies in its own file, where that is not how it lies here. */
export function readSheet(sheet: MarkSheet, params: MarkParams, legend: MarkSheet = sheet): ReadSheet {
  const marks = once(() => legendOf(legend, params));
  const index = once(() => indexLines(sheet.lines));
  const pens = once(() => {
    // Not those of the legend itself, which may lie a little elsewhere here.
    const isListed = (box: Rect) => marks().some((mark) => Math.hypot(middleOf(mark.box).x - middleOf(box).x, middleOf(mark.box).y - middleOf(box).y) < sizeOf(mark.box));
    return marks().flatMap((mark) => (isPlain(mark) || mark.lines.length > MOST_LINES ? [] : drawnOn(mark, index(), params, 3, null, isListed).map(({ width }) => ({ mark, ratio: width / penWidth(mark) }))));
  });
  return { ...sheet, legend: marks, index, pens };
}

type Lines = readonly (readonly number[])[];

/** A mark at the place of a change; `rest`: lines that changed inside of it and are none of its own. */
interface Found {
  mark: LegendMark;
  box: Rect;
  scale: number;
  turn: Turn;
  rest: boolean;
}

/** An upright box or a ring is a mark of many a sheet, and part of anything that is drawn. */
function isPlain({ lines, box, letters, fill, beside }: LegendMark): boolean {
  if (letters !== '' || fill !== '' || beside !== '') return false;
  const { x, y } = middleOf(box);
  const points = lines.flatMap(({ pts }) => pointsAlong(pts, sizeOf(box) / 4));
  const isRing = points.every((point) => Math.abs(Math.hypot(point.x - x, point.y - y) - sizeOf(box) / 2) <= 0.06 * sizeOf(box));
  const isBox = points.every((point) => Math.abs(Math.abs(point.x - x) - box.width / 2) < 0.3 || Math.abs(Math.abs(point.y - y) - box.height / 2) < 0.3);
  return isRing || isBox;
}

/** Two pens are the same so many times as wide, give or take this share. */
const PEN_SHARE = 0.25;

/**
 * It is drawn as the marks of that legend are on the sheet: a crossed box with
 * a thin pen is a post, and with the pen of the ◇ and the ▽ around it the
 * mark of the table. Where none of the others is there, it is drawn as in the
 * legend itself; and so many more of it are on the sheet at its size.
 */
function isUsed({ mark, scale, turn }: Found, pen: number, sheet: ReadSheet, params: MarkParams): boolean {
  const ratio = pen / penWidth(mark);
  const others = sheet.pens().filter((other) => other.mark.words.join() !== mark.words.join());
  const like = others.length > 0 ? others.map((other) => other.ratio) : [1];
  if (!like.some((one) => Math.abs(ratio - one) <= PEN_SHARE * one)) return false;
  if (turn === 0 && Math.abs(scale - 1) <= params.sameSize) return true;
  // The one that changed is one of them.
  const least = 1 + (isPlain(mark) || turn !== 0 ? 2 : mark.lines.length <= 4 ? 1 : 0);
  return least === 1 || mark.lines.length > MOST_LINES || drawnOn(mark, sheet.index(), params, least, scale).length >= least;
}

/** Lines are drawn over one another, but a mark is not so many times as long as it is. */
const LONGEST = 1.5;

/** Which mark of the legend some lines draw. Null for none, and where it could be one or another. */
function markOf(changed: Lines, sheet: ReadSheet, params: MarkParams): Found | null {
  if (changed.length === 0) return null;
  const box = boundsOf(changed.map((pts) => ({ pts })));
  const size = sizeOf(box);
  if (size > params.scale * params.size[1] || size < params.size[0] / 2) return null;
  const legend = sheet.legend();
  if (legend.length === 0) return null;
  const slack = slackOf(box, params);
  const near = sheet.index().touching(box);
  const middle = { x: box.x + box.width / 4, y: box.y + box.height / 4, width: box.width / 2, height: box.height / 2 };
  const inside = insideOf(box, sheet);
  const tags = tagsBeside(box, sheet.texts);
  const matches = legend.flatMap((mark) => TURNS.flatMap((turn) => {
    if (inside.letters !== mark.letters || inside.fill !== mark.fill) return [];
    const drawn = near.filter(({ color }) => sameColour(color, mark.color, SAME_COLOUR));
    const laid = laidIn(mark, box, turn, params);
    if (!laid || !isDrawnIn(mark, box, turn, drawn, params)) return [];
    const points = mark.lines.map(({ pts }) => pointsAlong(pts, sizeOf(mark.box) / 24).map(laid.put));
    const isOwn = inkOf(points.flatMap((list) => list.slice(1).map((to, n) => [list[n]!.x, list[n]!.y, to.x, to.y])), slack);
    const isOf = (pts: readonly number[]) => pointsAlong(pts, size / 12).every(isOwn);
    // Drawn inside of it with its own pen, a line is part of the mark, and that is another one: a box is in a crossed box, too.
    const own = drawn.filter(({ pts }) => isOf(pts));
    const pen = Math.max(...own.map(({ width }) => width));
    // So is one that goes through the middle of it and is not much longer.
    const isPart = (line: StrokeEntity) => liesIn(box, line.pts, slack) || (sizeOf(strokeBounds(line)) <= LONGEST * size && pointsAlong(line.pts, size / 12).some((point) => containsPoint(middle, point)));
    if (near.some((line) => isPart(line) && !isOf(line.pts) && Math.abs(line.width - pen) <= 0.2 * pen && sameColour(line.color, mark.color, SAME_COLOUR))) return [];
    if (lengthOf(own.map(({ pts }) => pts)) > LONGEST * laid.scale * lengthOf(mark.lines.map(({ pts }) => pts))) return [];
    return [{ mark, box, scale: laid.scale, turn, rest: !changed.every(isOf), pen }];
  }));
  // With what is written beside it: of two sockets the one with WP is the waterproof one.
  const tagged = matches.filter(({ mark }) => mark.beside !== '' && tags.includes(mark.beside));
  const found = tagged.length > 0 ? tagged : matches.filter(({ mark }) => mark.beside === '' && !(matches.some((other) => other.mark.beside !== '') && tags.length > 0));
  // As the sheet draws it beside the words, before one that is only so when it is turned.
  const best = found.some(({ turn }) => turn === 0) ? found.filter(({ turn }) => turn === 0) : found;
  if (best.length === 0 || best.some(({ mark }) => mark.words.join() !== best[0]!.mark.words.join())) return null;
  return isUsed(best[0]!, best[0]!.pen, sheet, params) ? best[0]! : null;
}

/** All of a mark is new (or gone), and not only a line that makes it one. */
const isWhole = ({ mark, box, turn }: Found, changed: Lines, params: MarkParams) => {
  const laid = laidIn(mark, box, turn, params)!;
  const isNew = inkOf(changed, slackOf(box, params));
  return mark.lines.every(({ pts }) => pointsAlong(pts, sizeOf(mark.box) / 12).every((point) => isNew(laid.put(point))));
};

/** Two lists of lines are the same ones, so far from one another; null where they are not. */
function shiftOf(was: Lines, now: Lines, within: number): [number, number] | null {
  if (was.length === 0 || was.length !== now.length) return null;
  const [a, b] = [boundsOf(was.map((pts) => ({ pts }))), boundsOf(now.map((pts) => ({ pts })))];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  if (Math.hypot(dx, dy) <= 2 * within) return null;
  const left = [...now];
  for (const pts of was) {
    const n = left.findIndex((other) => other.length === pts.length && other.every((v, k) => Math.abs(v - pts[k]! - (k % 2 === 0 ? dx : dy)) <= within));
    if (n < 0) return null;
    left.splice(n, 1);
  }
  return [dx, dy];
}

/** The line of a sheet that a piece of one lies on: the shortest there is. */
function lineUnder(pts: readonly number[], index: LineIndex, slack: number): StrokeEntity | null {
  const points = pointsAlong(pts, 2);
  const under = index.touching(boundsOf([{ pts }])).filter((line) => points.every(inkOf([line.pts], slack)));
  return under.sort((a, b) => sizeOf(strokeBounds(a)) - sizeOf(strokeBounds(b)))[0] ?? null;
}

/** So many times as long as the piece that changed, a line is one of what is around it. */
const LONGER = 4;

/** The lines that changed, from end to end: where a mark went on only a little, some of it is covered by what is there now. */
function wholeLines(pieces: Lines, index: LineIndex, slack: number): Lines | null {
  const whole = new Set<StrokeEntity>();
  for (const pts of pieces) {
    const line = lineUnder(pts, index, slack);
    if (!line || sizeOf(strokeBounds(line)) > LONGER * sizeOf(boundsOf(pieces.map((piece) => ({ pts: piece }))))) return null;
    whole.add(line);
  }
  return [...whole].map(({ pts }) => pts);
}

/** The same lines at the same place, drawn with another pen: what of it is another; null where they are not the same, or not all alike. */
function penOf({ kind, was, now }: Changed, sheets: { old: ReadSheet; new: ReadSheet }, slack: number): Known['pen'] | null {
  if (kind !== 'changed' || was.length !== now.length || !was.every((pts, n) => pts.length === now[n]!.length && pts.every((v, k) => Math.abs(v - now[n]![k]!) <= slack))) return null;
  const pens = was.map((pts, n) => {
    const [a, b] = [lineUnder(pts, sheets.old.index(), slack), lineUnder(now[n]!, sheets.new.index(), slack)];
    if (!a || !b) return null;
    const [dashedBefore, dashedNow] = [a.dashes !== undefined, b.dashes !== undefined];
    return {
      ...(dashedBefore !== dashedNow ? { dashed: dashedNow } : {}),
      ...(Math.abs(a.width - b.width) > 0.1 * Math.max(a.width, b.width) ? { width: [rounded(a.width), rounded(b.width)] as [number, number] } : {}),
      ...(sameColour(a.color, b.color, SAME_COLOUR) ? {} : { colour: true as const }),
    };
  });
  const [first] = pens;
  if (!first || Object.keys(first).length === 0) return null;
  return pens.every((pen) => JSON.stringify(pen) === JSON.stringify(first)) ? first : null;
}

/** The lines that make up a leader are few. */
const LEADER = 4;

/** Whether some lines are one leader or more, each to a note of its own; and to which. Null where any of them is not. */
function leadersTo(lines: Lines, notes: readonly { note: NoteThere; box: Rect }[], within: number): NoteThere[] | null {
  if (lines.length === 0 || lines.some((pts) => pts.length !== 4)) return null;
  // Those that begin where another ends are one.
  const left = [...lines];
  const found: NoteThere[] = [];
  while (left.length > 0) {
    const chain = [left.shift()!];
    for (let grown = true; grown; ) {
      grown = false;
      for (const [n, pts] of [...left.entries()].reverse()) {
        const meets = chain.some((other) => [0, 2].some((i) => [0, 2].some((j) => Math.hypot(other[i]! - pts[j]!, other[i + 1]! - pts[j + 1]!) <= within)));
        if (!meets) continue;
        chain.push(...left.splice(n, 1));
        grown = true;
      }
    }
    if (chain.length > LEADER) return null;
    const ends = chain.flatMap((pts) => [[pts[0]!, pts[1]!], [pts[2]!, pts[3]!]] as const);
    const to = notes.find(({ note: { size }, box }) => {
      // At either end of a line of it, and all of it on that side.
      const reach = 1.2 * size;
      const isBeside = (side: 'left' | 'right') => {
        const edge = side === 'left' ? box.x : box.x + box.width;
        const out = side === 'left' ? -1 : 1;
        return (
          ends.some(([x, y]) => (x - edge) * out >= -0.2 * size && (x - edge) * out <= reach && y >= box.y - 0.3 * size && y <= box.y + box.height + 0.3 * size) &&
          ends.every(([x]) => (x - edge) * out >= -0.2 * size)
        );
      };
      return isBeside('left') || isBeside('right');
    });
    // Two lines side by side to one label are the faces of a wall.
    if (!to || found.includes(to.note)) return null;
    found.push(to.note);
  }
  return found;
}

function leaderOf({ was, now }: Changed, notes: readonly NoteThere[], params: MarkParams): Known['leader'] | null {
  const there = (side: 'old' | 'new') => notes.flatMap((note) => (note[side] && isWorded(note.text) ? [{ note, box: note[side]! }] : []));
  const from = was.length === 0 ? [] : leadersTo(was, there('old'), params.off);
  const to = now.length === 0 ? [] : leadersTo(now, there('new'), params.off);
  if (!from || !to) return null;
  const [first, ...others] = new Set([...from, ...to]);
  if (!first || others.some(({ kind }) => kind !== first.kind)) return null;
  // Lines that are there both before and after go with notes that are.
  if (was.length > 0 && now.length > 0 && (from.length !== to.length || from.some((note) => !to.includes(note)))) return null;
  // As they are read, from the top down, not as their lines were drawn.
  const top = (note: NoteThere) => (note.new ?? note.old)!;
  const read = [first, ...others].sort((a, b) => top(a).y - top(b).y || top(a).x - top(b).x);
  return { note: read.map(({ text }) => text).join('、'), kind: first.kind };
}

/** What there is no doubt of about a change of some lines; undefined where that is nothing. */
export function knownOf(changed: Changed, sheets: { old: ReadSheet; new: ReadSheet }, notes: readonly NoteThere[], params: MarkParams): Known | undefined {
  const { kind, was, now } = changed;
  const within = params.off + 0.15;
  const markOn = { old: (lines: Lines) => markOf(lines, sheets.old, params), new: (lines: Lines) => markOf(lines, sheets.new, params) };
  const sameWords = (a: Found | null, b: Found | null) => a !== null && b !== null && a.mark.words.join() === b.mark.words.join();
  if (was.length > 0 && now.length > 0) {
    // Three lines at least, or what the comparison found to have moved as it was: two are the same all over a sheet.
    const pieces = kind === 'moved' || was.length > 2 ? shiftOf(was, now, within) : null;
    const from = wholeLines(was, sheets.old.index(), params.off);
    const to = from && wholeLines(now, sheets.new.index(), params.off);
    const shift = pieces ?? (from && to && from.length > 2 ? shiftOf(from, to, within) : null);
    if (shift) {
      // Which mark it is, from all of its lines: they are the same ones, so either side can tell.
      const [a, b] = [markOn.old(from ?? was), markOn.new(to ?? now)];
      const words = (b ?? a)?.mark.words;
      const isSure = words && !a?.rest && !b?.rest && (!a || !b || sameWords(a, b));
      const leader = isSure ? null : leaderOf(changed, notes, params);
      return { shift: [rounded(shift[0]), rounded(shift[1])], ...(isSure ? { mark: { old: words, new: words } } : {}), ...(leader ? { leader } : {}) };
    }
    const pen = penOf(changed, sheets, within);
    if (pen) return { pen };
  }
  const [a, b] = [markOn.old(was), markOn.new(now)];
  const isTold = a && b ? !sameWords(a, b) : a ? now.length === 0 && isWhole(a, was, params) : b ? was.length === 0 && isWhole(b, now, params) : false;
  if (isTold) return { mark: { old: a?.mark.words ?? null, new: b?.mark.words ?? null }, ...(a?.rest || b?.rest ? { rest: true as const } : {}) };
  const leader = leaderOf(changed, notes, params);
  return leader ? { leader } : undefined;
}
