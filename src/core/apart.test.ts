import { describe, expect, it } from 'vitest';
import { figuresApart, layerAt, placedAreas, type FigureApart } from './apart';
import type { Rect } from './geometry';
import type { TextEntity } from './normalize';
import { DEFAULT_PARAMS } from './params';
import { applyRegistration, registerRect, type Marks, type Registration } from './registration';
import type { StrokeEntity } from './strokes';

const SAME: Registration = { scaleX: 1, scaleY: 1, dx: 0, dy: 0 };

const line = (x0: number, y0: number, x1: number, y1: number, width = 0.5): StrokeEntity => ({ kind: 'line', pts: [x0, y0, x1, y1], width, color: '#000000' });

const text = (value: string, x: number, y: number, size = 8): TextEntity => ({
  text: value,
  x,
  y,
  bbox: { x, y: y - size, width: value.length * size, height: size },
  angle: 0,
  size,
});

/** A figure that is like no other: spokes of uneven length and a frame, in a box 120 wide and 90 high. */
const figure = (x: number, y: number, seed: number, name: string): Marks => {
  const strokes = [line(x, y, x + 120, y), line(x + 120, y, x + 120, y + 90), line(x + 120, y + 90, x, y + 90), line(x, y + 90, x, y)];
  for (let k = 0; k < 36; k++) {
    const [a, b] = [((k * 37 + seed * 11) % 101) / 101, ((k * 53 + seed * 29) % 97) / 97];
    strokes.push(line(x + 8 + 100 * a, y + 6 + 76 * b, x + 12 + 100 * b, y + 8 + 70 * a));
  }
  return { strokes, texts: [text(`${name}一`, x + 20, y + 30), text(`${name}二`, x + 60, y + 70), text('共通', x + 90, y + 20)] };
};

const redrawn = ({ strokes, texts }: Marks, r: Registration): Marks => ({
  strokes: strokes.map((s) => ({ ...s, pts: s.pts.map((v, i) => (i % 2 === 0 ? v * r.scaleX + r.dx : v * r.scaleY + r.dy)) })),
  texts: texts.map((t) => ({ ...t, ...applyRegistration(r, t), size: t.size * r.scaleX, bbox: registerRect(r, t.bbox) })),
});

const all = (...marks: Marks[]): Marks => ({ strokes: marks.flatMap((m) => m.strokes), texts: marks.flatMap((m) => m.texts) });

const find = (older: Marks, newer: Marks, page = SAME) => figuresApart(older, newer, page, DEFAULT_PARAMS);

const about = (r: Registration, there: Registration) => {
  expect(Math.abs(r.scaleX - there.scaleX)).toBeLessThan(0.002);
  expect(Math.abs(r.scaleY - there.scaleY)).toBeLessThan(0.002);
  for (const p of [{ x: 60, y: 100 }, { x: 400, y: 600 }]) {
    const [a, b] = [applyRegistration(r, p), applyRegistration(there, p)];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1);
  }
};

const A = figure(60, 100, 1, '甲');
const B = figure(60, 300, 2, '乙');
const C = figure(300, 300, 3, '丙');

describe('figuresApart', () => {
  it('finds nothing on a sheet that lies as it was registered', () => {
    expect(find(all(A, B, C), all(A, B, C))).toEqual([]);
    const r = { scaleX: 0.9, scaleY: 0.9, dx: 12, dy: 5 };
    expect(find(all(A, B), redrawn(all(A, B), r), r)).toEqual([]);
  });

  it('finds each figure that was moved and scaled on its own', () => {
    const [b, c] = [{ scaleX: 1.06, scaleY: 1.06, dx: 10, dy: -8 }, { scaleX: 0.92, scaleY: 0.925, dx: 14, dy: 60 }];
    const found = find(all(A, B, C), all(A, redrawn(B, b), redrawn(C, c)));
    expect(found).toHaveLength(2);
    const [first, second] = [...found].sort((p, q) => q.registration.scaleX - p.registration.scaleX) as [FigureApart, FigureApart];
    about(first.registration, b);
    about(second.registration, c);
    expect(first.old.strokes.size).toBe(40);
    expect(first.new.strokes.size).toBe(40);
    // Its labels go with it, the one that all three have too.
    expect([...first.old.texts].map((t) => t.text).sort()).toEqual(['乙一', '乙二', '共通'].sort());
  });

  it('finds one with no letters on it', () => {
    const bare = { ...B, texts: [] };
    const b = { scaleX: 1.15, scaleY: 1.14, dx: -9, dy: -30 };
    const found = find(all(A, bare), all(A, redrawn(bare, b)));
    expect(found).toHaveLength(1);
    about(found[0]!.registration, b);
  });

  it('finds one that was drawn on: something put in, something taken out', () => {
    const b = { scaleX: 1.06, scaleY: 1.06, dx: 10, dy: -8 };
    const now = redrawn(B, b);
    const drawnOn = { ...now, strokes: [...now.strokes.slice(0, 4), ...now.strokes.slice(8), line(80, 320, 150, 340), line(80, 320, 90, 360), line(230, 330, 260, 380)] };
    const found = find(all(A, B), all(A, drawnOn));
    expect(found).toHaveLength(1);
    about(found[0]!.registration, b);
    // What is only in one of them is of the figure all the same: it lies in it.
    expect(found[0]!.old.strokes.size).toBe(40);
  });

  it('leaves none of its lines behind that fall on the next one where the sheet has them', () => {
    // Hatching every 5 points, and the figure went 5 points to the side.
    const hatched = { ...B, strokes: [...B.strokes, ...Array.from({ length: 20 }, (_, k) => line(70 + 5 * k, 310, 70 + 5 * k, 330))] };
    const b = { scaleX: 1, scaleY: 1, dx: 5, dy: 0 };
    const found = find(all(A, hatched), all(A, redrawn(hatched, b)));
    expect(found).toHaveLength(1);
    expect(found[0]!.same.lines).toBe(60);
    expect(found[0]!.old.strokes.size).toBe(60);
    expect(found[0]!.new.strokes.size).toBe(60);
  });

  it('takes no figure for another, nor a few lines for a figure', () => {
    expect(find(all(A, B), all(A, C))).toEqual([]);
    const few = { ...B, strokes: B.strokes.slice(0, 12) };
    expect(find(all(A, few), all(A, redrawn(few, { scaleX: 1.1, scaleY: 1.1, dx: 0, dy: -20 })))).toEqual([]);
  });

  it('takes no rows of dots for a figure: lines that all go one way are the rules of a table', () => {
    const dotted: Marks = { texts: [], strokes: [0, 20, 40, 60].flatMap((y) => Array.from({ length: 40 }, (_, k) => line(70 + 5 * k, 400 + y, 70.4 + 5 * k + (k % 7) / 5, 400 + y))) };
    expect(find(all(A, dotted), all(A, redrawn(dotted, { scaleX: 1, scaleY: 1, dx: 233, dy: 12 })))).toEqual([]);
  });

  it('takes no lines for a figure that are strewn over the sheet, though all went the same way', () => {
    // The little tables in the columns of a specification, a line more over them.
    const strewn: Marks = {
      texts: [text('種別', 80, 320), text('規格', 170, 400), text('備考', 350, 480)],
      strokes: Array.from({ length: 12 }, (_, k) => [70 + 90 * (k % 4), 300 + 80 * Math.floor(k / 4)] as const).flatMap(([x, y]) => [0, 9, 18].map((v) => line(x, y + v, x + 41 + v, y + v)).concat(line(x, y, x, y + 18), line(x + 41, y, x + 41, y + 18))),
    };
    expect(find(all(A, strewn), all(A, redrawn(strewn, { scaleX: 1, scaleY: 1, dx: 0, dy: 31 })))).toEqual([]);
  });

  it('takes two figures that went the same way for two', () => {
    const r = { scaleX: 1.1, scaleY: 1.1, dx: 7, dy: -20 };
    const figures = find(all(A, B, C), all(A, redrawn(all(B, C), r)));
    expect(figures).toHaveLength(2);
    for (const figure of figures) {
      about(figure.registration, r);
      expect(figure.same.lines).toBe(B.strokes.length);
      expect(figure.same.texts).toHaveLength(3);
    }
  });

  it('leaves text elsewhere on the sheet out of it that went as far as it did', () => {
    const r = { scaleX: 1, scaleY: 1, dx: 0, dy: 31 };
    const far: Marks = { strokes: [], texts: [text('遠い注記', 420, 120), text('別の注記', 430, 500)] };
    const [figure] = find(all(A, B, far), all(A, redrawn(all(B, far), r)));
    expect(figure!.same.texts).toHaveLength(3);
    expect(figure!.same.new.width).toBeLessThan(130);
  });

  it('does not take a figure that was stretched one way for the same figure', () => {
    expect(find(all(A, B), all(A, redrawn(B, { scaleX: 1.2, scaleY: 1, dx: -12, dy: 0 })))).toEqual([]);
  });

  it('tells with which pen it is drawn: one that grew with it, or the same as before', () => {
    const b = { scaleX: 1.3, scaleY: 1.3, dx: -10, dy: -80 };
    const now = redrawn(B, b);
    expect(find(all(A, B), all(A, now))[0]!.pen).toBe(1);
    const thicker = { ...now, strokes: now.strokes.map((s) => ({ ...s, width: s.width * 1.3 })) };
    expect(find(all(A, B), all(A, thicker))[0]!.pen).toBeCloseTo(1.3, 2);
  });
});

describe('placedAreas', () => {
  const holds = (areas: readonly Rect[], x: number, y: number) => areas.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);

  it('gives a figure what is nearest to its own ink, and none of its neighbour', () => {
    const b = { scaleX: 1.06, scaleY: 1.06, dx: 10, dy: -8 };
    const newer = all(A, redrawn(B, b), C);
    const [found] = find(all(A, B, C), newer);
    const areas = placedAreas([found!.new], newer, { width: 595, height: 842 }, DEFAULT_PARAMS.align);
    expect(areas).toHaveLength(1);
    const at = (x: number, y: number) => applyRegistration(b, { x, y });
    for (const p of [at(62, 302), at(120, 345), at(178, 388)]) expect(holds(areas[0]!, p.x, p.y)).toBe(true);
    for (const [x, y] of [[62, 102], [120, 145], [305, 305], [360, 345], [500, 800]] as const) expect(holds(areas[0]!, x, y)).toBe(false);
    // No two of them lie on one another.
    const total = areas[0]!.reduce((sum, r) => sum + r.width * r.height, 0);
    expect(total).toBeLessThan(200 * 170);
  });
});

describe('layerAt', () => {
  it('tells by which registration a place on the old or the new page was compared', () => {
    const page = { registration: SAME, apart: [{ registration: { scaleX: 1, scaleY: 1, dx: 100, dy: 0 }, old: [{ x: 0, y: 0, width: 50, height: 50 }], new: [{ x: 100, y: 0, width: 50, height: 50 }] }] };
    expect(layerAt(page, 'old', { x: 10, y: 10, width: 5, height: 5 }).dx).toBe(100);
    expect(layerAt(page, 'new', { x: 10, y: 10, width: 5, height: 5 }).dx).toBe(0);
    expect(layerAt(page, 'new', { x: 110, y: 10, width: 5, height: 5 }).dx).toBe(100);
    expect(layerAt({ registration: SAME }, 'new', { x: 110, y: 10, width: 5, height: 5 })).toBe(SAME);
  });
});
