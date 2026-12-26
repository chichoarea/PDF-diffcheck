import { containsPoint, liesIn, unionRect, type Rect } from '../geometry';
import type { StrokeChange, StrokeGroup } from '../diffStrokes';
import type { MarkParams } from '../params';
import { Grid } from '../planar';
import type { ChangeKind, Known } from '../report';
import { strokeBounds } from '../strokes';
import type { NoteThere } from './known';
import { BESIDE, sameMark, type Fill, type MarkSheet } from './legend';
import { placesOf, placesOn, type Placed, type ReadSheet } from './placed';
import { withoutTaken } from './tags';
import { grown, inkOf, isMirrored, laidIn, middleOf, overlap, pointsAlong, sizeOf, slackOf, type Turn } from './shape';

// The marks of the legend that changed, each told as one: the ring, the letter
// in it and what it is filled with are three changes to the comparison, and
// one socket to whoever reads the drawing. So the marks are looked for where
// anything changed, on either sheet, and those of the one are held against
// those of the other; what they are drawn with is told with them. What was
// drawn along with them, the wiring from one to the next, is left as it was.

/** What the comparison found, all of it as it lies on the new sheet. */
export interface Changes {
  strokes: readonly StrokeChange[];
  texts: readonly NoteThere[];
  /** The filled areas that only the one sheet has, or only the other. */
  fills: { old: readonly Fill[]; new: readonly Fill[] };
}

export interface MarkChange {
  kind: ChangeKind;
  known: Known;
  /** Where it was and where it is, with what is written in it and beside it. */
  was: Rect | null;
  now: Rect | null;
  /** The lines, the texts and the filled areas that are told with it. */
  lines: StrokeGroup['lines'];
  texts: NoteThere[];
  fills: Rect[];
}

type Side = 'old' | 'new';
const PTS = { old: 'was', new: 'now' } as const;

/** What of a mark changed: numbers of the lines, of the texts and of the areas. */
interface Parts {
  lines: number[];
  /** Other lines that changed inside of it. */
  inner: number[];
  texts: number[];
  fills: number[];
}

interface Mark extends Placed, Parts {
  side: Side;
  /** All of it is new, or gone, and not only what makes it another one. */
  whole: boolean;
}

/** No further off than this it is where it was (points). */
const SAME_PLACE = 1;
/** Two marks are at one place if their middles are no further apart than this share of the larger one. */
const ONE_PLACE = 0.5;
/** The same mark so many times its size away went there, where nothing else tells… */
const NEAR = 3;
/** …and one without lines, of which nothing else can tell. */
const NEAR_SOLID = 10;

const rounded = (v: number) => Math.round(v * 100) / 100 || 0;
const apart = (a: Placed, b: Placed) => Math.hypot(middleOf(a.box).x - middleOf(b.box).x, middleOf(a.box).y - middleOf(b.box).y);
/** The two are one mark of the legend: they are drawn alike, whatever else it says of it now. */
const isOne = (a: Placed, b: Placed, params: MarkParams) => a.mark === b.mark || sameMark(a.mark, b.mark, params);

/** How a mark was turned on the way from one way it lay to another, with the clock; and whether it was turned over, left for right, before that. */
function turnOf(from: Turn, to: Turn): Pick<Known, 'turn' | 'flipped'> {
  const isFlipped = isMirrored(from) !== isMirrored(to);
  const quarters = isFlipped && isMirrored(from) ? to + from : to - from;
  const turn = 90 * (((quarters % 4) + 4) % 4);
  return { turn: turn === 270 ? -90 : turn, ...(isFlipped ? { flipped: true as const } : {}) };
}

/** What changed, to be asked for by its place. */
function byPlace(changes: Changes, side: Side) {
  const [lines, texts, fills] = [new Grid<number>(32), new Grid<number>(32), new Grid<number>(32)];
  changes.strokes.forEach((change, n) => {
    const pts = change[PTS[side]];
    if (pts) lines.insert(strokeBounds({ pts }), n);
  });
  changes.texts.forEach((text, n) => text[side] && texts.insert(text[side], n));
  changes.fills[side].forEach(({ box }, n) => fills.insert(box, n));
  return { lines, texts, fills };
}

function partsOf(placed: Placed, side: Side, changes: Changes, at: ReturnType<typeof byPlace>, sheet: ReadSheet, params: MarkParams): Mark {
  const { box, mark, draws, turn } = placed;
  const slack = slackOf(box, params);
  const wide = grown(box, slack);
  const [lines, inner]: [number[], number[]] = [[], []];
  for (const n of at.lines.query(wide)) {
    const pts = changes.strokes[n]![PTS[side]]!;
    if (!mark.glyph && liesIn(box, pts, slack)) (draws(pts) ? lines : inner).push(n);
  }
  const texts = at.texts.query(grown(box, sizeOf(box))).filter((n) => {
    const { text, [side]: there } = changes.texts[n]!;
    if (containsPoint(box, middleOf(there!))) return true;
    return mark.beside !== '' && text.replace(/\s/gu, '') === mark.beside && overlap(there!, grown(box, BESIDE * sizeOf(box)));
  });
  const fills = at.fills.query(box).filter((n) => {
    const { box: there } = changes.fills[side][n]!;
    return containsPoint(box, middleOf(there)) && sizeOf(there) <= 1.1 * sizeOf(box);
  });
  // All of its lines, and all there is in it.
  const isNew = inkOf(at.lines.query(wide).map((n) => changes.strokes[n]![PTS[side]]!), slack);
  const laid = laidIn(mark, box, turn, params);
  const near = sheet.near(box);
  const isAll = () =>
    (mark.solid ? fills.length > 0 : laid !== null && mark.lines.every(({ pts }) => pointsAlong(pts, sizeOf(mark.box) / 12).every((point) => isNew(laid.put(point))))) &&
    near.texts.filter(({ bbox }) => containsPoint(box, middleOf(bbox))).every(({ bbox }) => texts.some((n) => overlap(changes.texts[n]![side]!, bbox))) &&
    (mark.fill === '' || fills.length > 0);
  return { ...placed, side, lines, inner, texts, fills, whole: mark.glyph ? texts.length > 0 : isAll() };
}

/** What is new on a sheet, or gone from it, as a sheet of its own. */
function onlyChanged(changes: Changes, side: Side, sheet: ReadSheet): MarkSheet {
  const lines = changes.strokes.flatMap(({ [PTS[side]]: pts, width }) => {
    if (!pts) return [];
    const [first] = sheet.index().touching(strokeBounds({ pts })).filter((line) => pointsAlong(pts, 1).every(inkOf([line.pts], 0.3)));
    return first ? [{ ...first, pts: [...pts], width }] : [];
  });
  const boxes = changes.texts.flatMap(({ [side]: box }) => box ?? []);
  return { lines, texts: sheet.texts.filter(({ bbox }) => boxes.some((box) => overlap(box, bbox))), fills: changes.fills[side] };
}

const isTouched = ({ lines, texts, fills }: Parts) => lines.length > 0 || texts.length > 0 || fills.length > 0;

/** How much the comparison has of the one having become the other: lines and texts that went from there to here. */
function linksOf(olds: readonly Mark[], news: readonly Mark[], { strokes, texts }: Changes): (a: Mark, b: Mark) => number {
  const counts = new Map<Mark, Map<Mark, number>>();
  const link = (a: Mark | undefined, b: Mark | undefined) => {
    if (!a || !b) return;
    const row = counts.get(a) ?? new Map<Mark, number>();
    counts.set(a, row.set(b, (row.get(b) ?? 0) + 1));
  };
  const ownerOf = (marks: readonly Mark[], key: 'lines' | 'texts') => new Map(marks.flatMap((mark) => mark[key].map((n) => [n, mark] as const)));
  const [wasIn, isIn] = [ownerOf(olds, 'lines'), ownerOf(news, 'lines')];
  // Taken out and put in, but told by the comparison to be the same ones.
  const taken = new Map<number, Mark>();
  strokes.forEach(({ mark, was }, n) => mark !== undefined && was && wasIn.has(n) && taken.set(mark, wasIn.get(n)!));
  strokes.forEach(({ mark, was, now }, n) => {
    if (was && now) link(wasIn.get(n), isIn.get(n));
    else if (now && mark !== undefined) link(taken.get(mark), isIn.get(n));
  });
  const [textWas, textIs] = [ownerOf(olds, 'texts'), ownerOf(news, 'texts')];
  texts.forEach(({ kind }, n) => kind === 'moved' && link(textWas.get(n), textIs.get(n)));
  return (a, b) => counts.get(a)?.get(b) ?? 0;
}

/** Each of some with the one of others it goes with, the surest first. */
function pairUp(olds: readonly Mark[], news: readonly Mark[], rank: (a: Mark, b: Mark) => number | null): [Mark, Mark][] {
  const all = olds.flatMap((a) => news.flatMap((b) => {
    const at = rank(a, b);
    return at === null ? [] : [{ a, b, at }];
  }));
  all.sort((p, q) => p.at - q.at);
  const used = new Set<Mark>();
  return all.flatMap(({ a, b }): [Mark, Mark][] => {
    if (used.has(a) || used.has(b)) return [];
    used.add(a).add(b);
    return [[a, b]];
  });
}

/** The marks that changed; and the lines and the filled areas that are none of theirs. */
export function marksChanged(changes: Changes, sheets: { old: ReadSheet; new: ReadSheet }, params: MarkParams): { marks: MarkChange[]; strokes: StrokeChange[]; fills: Changes['fills'] } {
  const areas = [
    ...changes.strokes.flatMap(({ was, now }) => [was, now].flatMap((pts) => (pts ? [strokeBounds({ pts })] : []))),
    ...changes.texts.flatMap((text) => [text.old, text.new].flatMap((box) => (box ? [box] : []))),
    ...[...changes.fills.old, ...changes.fills.new].map(({ box }) => box),
  ];
  const marksOn = (side: Side) => {
    const at = byPlace(changes, side);
    return placesOn(sheets[side], areas, params).map((placed) => partsOf(placed, side, changes, at, sheets[side], params));
  };
  const all = { old: marksOn('old'), new: marksOn('new') };
  if (all.old.length === 0 && all.new.length === 0) return { marks: [], strokes: [...changes.strokes], fills: changes.fills };

  // The same mark at the same place: what changed there is something else.
  const stayed = new Set(pairUp(all.old, all.new, (a, b) => (isOne(a, b, params) && a.turn === b.turn && apart(a, b) <= SAME_PLACE ? apart(a, b) : null)).flat());
  const left = { old: all.old.filter((one) => !stayed.has(one)), new: all.new.filter((one) => !stayed.has(one)) };

  // One that is gone, and nowhere to be seen: it may be on top of something else.
  for (const [side, other] of [['old', 'new'], ['new', 'old']] as const) {
    const missed = left[side].filter((one) => one.whole && one.lines.length > 0).filter((one, n, all) => !all.slice(0, n).some((also) => also.turn === one.turn && Math.abs(also.scale / one.scale - 1) <= 0.01 && isOne(one, also, params)));
    if (missed.length === 0) continue;
    const [changed, at] = [onlyChanged(changes, other, sheets[other]), byPlace(changes, other)];
    for (const one of missed) {
      for (const placed of placesOf(one, changed, sheets[other], params)) {
        if (all[other].some((there) => apart(there, placed) <= ONE_PLACE * sizeOf(placed.box))) continue;
        const mark = { ...partsOf(placed, other, changes, at, sheets[other], params), whole: true };
        all[other].push(mark);
        left[other].push(mark);
      }
    }
  }

  // …that went elsewhere: as the comparison has it of its lines, or no further than what is right beside it.
  const linked = linksOf(left.old, left.new, changes);
  const went = pairUp(left.old, left.new, (a, b) => {
    if (!isOne(a, b, params) || !isTouched(a) || !isTouched(b)) return null;
    const links = linked(a, b);
    const far = apart(a, b);
    // Turned where it stands.
    if (a.turn !== b.turn && far <= ONE_PLACE * sizeOf(a.box)) return null;
    if (links > 0) return far / 1e6 - links;
    return far > SAME_PLACE && far <= (a.mark.solid ? NEAR_SOLID : NEAR) * sizeOf(a.box) ? far : null;
  });
  const gone = new Set(went.flat());
  // One in the place of another, or turned where it stands.
  const there = pairUp(
    left.old.filter((one) => !gone.has(one)),
    left.new.filter((one) => !gone.has(one)),
    (a, b) => (apart(a, b) <= ONE_PLACE * Math.max(sizeOf(a.box), sizeOf(b.box)) && (isTouched(a) || isTouched(b)) ? apart(a, b) : null),
  );
  const paired = new Set([...gone, ...there.flat()]);
  const single = [...left.old, ...left.new].filter((one) => !paired.has(one) && one.whole && isTouched(one));

  const taken = { old: new Set<number>(), new: new Set<number>() };
  const filled = { old: new Set<number>(), new: new Set<number>() };
  const tell = (kind: ChangeKind, a: Mark | null, b: Mark | null, more: Pick<Known, 'shift' | 'turn' | 'flipped'> = {}): MarkChange => {
    const both = [a, b].flatMap((one) => (one ? [one] : []));
    // A line drawn inside of it that went along with it is only that.
    const alongside = (n: number) => {
      const { was, now } = changes.strokes[n]!;
      return more.shift !== undefined && was !== null && now !== null && Math.abs(now[0]! - was[0]! - more.shift[0]) <= SAME_PLACE && Math.abs(now[1]! - was[1]! - more.shift[1]) <= SAME_PLACE;
    };
    const rest = both.some(({ inner }) => inner.some((n) => !alongside(n)));
    const linesOf = (one: Mark | null) => (one ? [...one.lines, ...one.inner].filter((n) => !taken[one.side].has(n)) : []);
    const [from, to] = [linesOf(a), linesOf(b)];
    for (const n of from) taken.old.add(n);
    for (const n of to) taken.new.add(n);
    for (const one of both) for (const n of one.fills) filled[one.side].add(n);
    const texts = [...new Set(both.flatMap((one) => one.texts))].map((n) => changes.texts[n]!);
    const boxOf = (one: Mark | null) =>
      one && [...one.texts.map((n) => changes.texts[n]![one.side]!), ...one.fills.map((n) => changes.fills[one.side][n]!.box)].reduce(unionRect, one.box);
    return {
      kind,
      known: { mark: { old: a?.mark.words ?? null, new: b?.mark.words ?? null }, ...more, ...(rest ? { rest: true as const } : {}) },
      was: boxOf(a),
      now: boxOf(b),
      lines: { was: from.map((n) => changes.strokes[n]!.was!), now: to.map((n) => changes.strokes[n]!.now!) },
      texts,
      fills: both.flatMap((one) => one.fills.map((n) => changes.fills[one.side][n]!.box)),
    };
  };
  const marks = [
    ...went.map(([a, b]) => {
      const [from, to] = [middleOf(a.box), middleOf(b.box)];
      return tell('moved', a, b, { shift: [rounded(to.x - from.x), rounded(to.y - from.y)], ...(a.turn === b.turn ? {} : turnOf(a.turn, b.turn)) });
    }),
    ...there.map(([a, b]) => tell('changed', a, b, isOne(a, b, params) ? turnOf(a.turn, b.turn) : {})),
    ...single.map((one) => (one.side === 'old' ? tell('removed', one, null) : tell('added', null, one))),
  ];
  // A line that went from a mark to where there is none was taken out there, and put in here.
  return { marks, strokes: withoutTaken(changes.strokes, taken), fills: { old: changes.fills.old.filter((_, n) => !filled.old.has(n)), new: changes.fills.new.filter((_, n) => !filled.new.has(n)) } };
}
