import { describe, expect, it } from 'vitest';
import type { PageContent, RawClip, RawPath, RawText, Subpath } from './engine';
import { DEFAULT_PARAMS } from './params';
import { resolveVisibility } from './visibility';

const P = DEFAULT_PARAMS.visibility;

const text = (str: string, x: number, y: number, over: Partial<RawText> = {}): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 8, width: str.length * 6, height: 10 },
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
  ...over,
});

const rectPath = (x: number, y: number, w: number, h: number): Subpath => [
  [x, y, x + w, y],
  [x + w, y, x + w, y + h],
  [x + w, y + h, x, y + h],
  [x, y + h, x, y],
];

const solid = { width: 0.5, color: '#000000', alpha: 1, dash: [], dashPhase: 0 };

const stroke = (pieces: Subpath, over: Partial<RawPath> = {}): RawPath => ({
  subpaths: [pieces],
  stroke: solid,
  fill: null,
  order: 0,
  layerOn: true,
  clip: -1,
  ...over,
});

const fill = (pieces: Subpath, order: number, over: Partial<RawPath> = {}): RawPath => ({
  subpaths: [pieces],
  stroke: null,
  fill: { color: '#ffffff', alpha: 1, evenOdd: false },
  order,
  layerOn: true,
  clip: -1,
  ...over,
});

const page = (over: Partial<PageContent>): PageContent => ({
  texts: [],
  paths: [],
  clips: [],
  unplacedTexts: 0,
  images: [],
  ...over,
});
const run = (content: Partial<PageContent>) => resolveVisibility(page(content), P);
const lines = (content: Partial<PageContent>) =>
  run(content).strokes.map((s) => s.pts.map((v) => +v.toFixed(3)));

describe('text visibility', () => {
  it('keeps ordinary text', () => {
    const out = run({ texts: [text('910', 50, 50)] });
    expect(out.texts.map((t) => t.str)).toEqual(['910']);
    expect(out.hidden.texts).toBe(0);
  });

  it('drops text painted in an invisible rendering mode', () => {
    const out = run({ texts: [text('ocr layer', 50, 50, { invisible: true }), text('X1', 0, 20)] });
    expect(out.texts.map((t) => t.str)).toEqual(['X1']);
    expect(out.hidden.texts).toBe(1);
  });

  it('drops text on a layer that is switched off', () => {
    expect(run({ texts: [text('draft', 50, 50, { layerOn: false })] }).texts).toEqual([]);
  });

  it('drops text under a white mask painted later', () => {
    const out = run({
      texts: [text('910', 50, 50, { order: 1 })],
      paths: [fill(rectPath(40, 30, 60, 40), 2)],
    });
    expect(out.texts).toEqual([]);
  });

  it('keeps text painted on top of a fill', () => {
    const out = run({
      texts: [text('910', 50, 50, { order: 3 })],
      paths: [fill(rectPath(40, 30, 60, 40), 2)],
    });
    expect(out.texts).toHaveLength(1);
  });

  it('keeps text a mask covers only partly', () => {
    const out = run({
      texts: [text('910', 50, 50, { order: 1 })],
      paths: [fill(rectPath(40, 30, 15, 40), 2)],
    });
    expect(out.texts).toHaveLength(1);
  });

  it('does not treat a transparent or pattern fill as a mask', () => {
    const glass = fill(rectPath(40, 30, 60, 40), 2);
    glass.fill = { color: '#ffffff', alpha: 0.5, evenOdd: false };
    const hatch = fill(rectPath(40, 30, 60, 40), 3);
    hatch.fill = { color: null, alpha: 1, evenOdd: false };
    expect(run({ texts: [text('910', 50, 50, { order: 1 })], paths: [glass, hatch] }).texts).toHaveLength(1);
  });

  it('does not hide what shows through a fill, but for what is in the same group with it', () => {
    const through = fill(rectPath(40, 30, 60, 40), 4);
    through.fill = { color: '#ffffb0', alpha: 1, evenOdd: false, hidesFrom: 2 };
    const texts = [text('910', 50, 50, { order: 1 }), text('455', 50, 50, { order: 3 })];
    const out = run({ texts, paths: [stroke([[30, 45, 110, 45]], { order: 0 }), through] });
    expect(out.texts.map((t) => t.str)).toEqual(['910']);
    expect(out.strokes.map((s) => s.pts)).toEqual([[30, 45, 110, 45]]);
  });

  it('ignores a mask on a layer that is off, and one clipped away from the text', () => {
    const off = fill(rectPath(40, 30, 60, 40), 2, { layerOn: false });
    const clipped = fill(rectPath(40, 30, 60, 40), 3, { clip: 0 });
    const clips: RawClip[] = [{ parent: -1, subpaths: [rectPath(500, 500, 10, 10)], evenOdd: false }];
    expect(run({ texts: [text('910', 50, 50, { order: 1 })], paths: [off, clipped], clips }).texts).toHaveLength(1);
  });

  it('drops text outside its clip region and keeps text inside', () => {
    const clips: RawClip[] = [{ parent: -1, subpaths: [rectPath(0, 0, 100, 100)], evenOdd: false }];
    const out = run({
      texts: [text('in', 20, 50, { clip: 0 }), text('out', 300, 50, { clip: 0 })],
      clips,
    });
    expect(out.texts.map((t) => t.str)).toEqual(['in']);
  });

  it('keeps a text painted in parts, each within a clip of its own', () => {
    // As Word writes a line: 「支持要領」 in one box, 「(一)」 in the next, 「参照。」 in a third.
    const box = (x: number, width: number): RawClip => ({ parent: -1, subpaths: [rectPath(x, 40, width, 12)], evenOdd: false });
    const clips = [box(20, 26), box(46, 14), box(60, 20), box(400, 60)];
    const parts = [
      { from: 0, to: 0.44, clip: 0 },
      { from: 0.44, to: 0.67, clip: 1 },
      { from: 0.67, to: 1, clip: 2 },
    ];
    const line = text('支持要領(一)参照', 20, 50, { clip: 0, clips: parts });
    // The middle of the line is not in the clip of its first part.
    expect(run({ texts: [{ ...line, clips: undefined }], clips }).texts).toHaveLength(0);
    expect(run({ texts: [line], clips }).texts).toHaveLength(1);
    // Cut away is what has no part within its clip.
    expect(run({ texts: [{ ...line, clips: parts.map((part) => ({ ...part, clip: 3 })) }], clips }).texts).toHaveLength(0);
    expect(run({ texts: [{ ...line, clips: parts.map((part, n) => (n === 2 ? part : { ...part, clip: 3 })) }], clips }).texts).toHaveLength(1);
  });

  it('finds the parts of a text that runs up the page or backwards', () => {
    const clips: RawClip[] = [
      { parent: -1, subpaths: [rectPath(90, 160, 12, 40)], evenOdd: false },
      { parent: -1, subpaths: [rectPath(90, 100, 12, 60)], evenOdd: false },
    ];
    const up = text('支持要領(一)参照', 100, 200, { angle: -90, bbox: { x: 92, y: 140, width: 10, height: 60 } });
    // It begins at the bottom.
    expect(run({ texts: [{ ...up, clips: [{ from: 0, to: 0.5, clip: 0 }] }], clips }).texts).toHaveLength(1);
    expect(run({ texts: [{ ...up, clips: [{ from: 0, to: 0.5, clip: 1 }] }], clips }).texts).toHaveLength(0);
    expect(run({ texts: [{ ...up, angle: 90, clips: [{ from: 0, to: 0.5, clip: 1 }] }], clips }).texts).toHaveLength(1);
  });

  it('applies every clip of a nested chain', () => {
    const clips: RawClip[] = [
      { parent: -1, subpaths: [rectPath(0, 0, 100, 100)], evenOdd: false },
      { parent: 0, subpaths: [rectPath(50, 0, 200, 100)], evenOdd: false },
    ];
    const out = run({
      texts: [text('a', 20, 50, { clip: 1 }), text('b', 70, 50, { clip: 1 }), text('c', 150, 50, { clip: 1 })],
      clips,
    });
    expect(out.texts.map((t) => t.str)).toEqual(['b']);
  });
});

describe('stroke visibility', () => {
  it('keeps a plain line with its style', () => {
    const out = run({ paths: [stroke([[0, 10, 100, 10]])] });
    expect(out.strokes).toEqual([{ kind: 'line', pts: [0, 10, 100, 10], width: 0.5, color: '#000000' }]);
  });

  it('reads a thin filled rectangle as a line as wide as the rectangle', () => {
    // How office software draws table rules: 100 long and 0.5 thick.
    const rule = fill(rectPath(10, 20, 100, 0.5), 0, { fill: { color: '#000000', alpha: 1, evenOdd: false } });
    expect(run({ paths: [rule] }).strokes).toEqual([
      { kind: 'line', pts: [10, 20.25, 110, 20.25], width: 0.5, color: '#000000' },
    ]);
    // An upright one, and a small square dot where two rules meet.
    const black = { fill: { color: '#000000', alpha: 1, evenOdd: false } };
    const out = run({ paths: [fill(rectPath(10, 20, 1, 60), 0, black), fill(rectPath(10, 20, 1, 1), 1, black)] });
    expect(out.strokes).toEqual([
      { kind: 'line', pts: [10.5, 20, 10.5, 80], width: 1, color: '#000000' },
      { kind: 'line', pts: [10, 20.5, 11, 20.5], width: 1, color: '#000000' },
    ]);
  });

  it('reads a thin rectangle the same whichever way its outline was written', () => {
    const black = { color: '#000000', alpha: 1, evenOdd: false };
    // Closed by a fifth piece, drawn the other way round, and left open (a fill closes it).
    const closed: Subpath = [...rectPath(0, 0, 40, 2), [0, 0, 0, 0]];
    const reversed: Subpath = [[0, 0, 0, 2], [0, 2, 40, 2], [40, 2, 40, 0], [40, 0, 0, 0]];
    const open: Subpath = rectPath(0, 0, 40, 2).slice(0, 3);
    for (const outline of [closed, reversed, open]) {
      expect(lines({ paths: [fill(outline, 0, { fill: black })] })).toEqual([[0, 1, 40, 1]]);
    }
  });

  it('reads a slanted thin rectangle as a slanted line', () => {
    // 50 long, 2 thick, along the direction (3, 4) / 5.
    const outline: Subpath = [
      [0.8, -0.6, 30.8, 39.4],
      [30.8, 39.4, 29.2, 40.6],
      [29.2, 40.6, -0.8, 0.6],
      [-0.8, 0.6, 0.8, -0.6],
    ];
    const out = run({ paths: [fill(outline, 0, { fill: { color: '#333333', alpha: 1, evenOdd: false } })] });
    expect(out.strokes).toHaveLength(1);
    expect(out.strokes[0]!.pts.map((v) => +v.toFixed(3))).toEqual([0, 0, 30, 40]);
    expect(out.strokes[0]!.width).toBeCloseTo(2);
  });

  it('does not read a wider fill, another shape or an unpainted fill as a line', () => {
    const black = { color: '#000000', alpha: 1, evenOdd: false };
    const triangle: Subpath = [[0, 0, 40, 0], [40, 0, 40, 1], [40, 1, 0, 0]];
    const lopsided: Subpath = [[0, 0, 40, 0], [40, 0, 40, 1], [40, 1, 5, 1], [5, 1, 0, 0]];
    const out = run({
      paths: [
        fill(rectPath(0, 0, 100, 3.5), 0, { fill: black }),
        fill(triangle, 1, { fill: black }),
        fill(lopsided, 2, { fill: black }),
        fill(rectPath(0, 0, 100, 0.5), 3, { fill: { color: null, alpha: 1, evenOdd: false } }),
        fill(rectPath(0, 0, 100, 0.5), 4, { fill: { color: '#000000', alpha: 0, evenOdd: false } }),
        fill(rectPath(0, 0, 100, 0.5), 5, { fill: black, layerOn: false }),
      ],
    });
    expect(out.strokes).toEqual([]);
  });

  it('cuts a rule drawn as a fill where a later mask covers it, and lets it hide nothing itself', () => {
    const black = { color: '#000000', alpha: 1, evenOdd: false };
    expect(
      lines({ paths: [fill(rectPath(0, 10, 100, 1), 1, { fill: black }), fill(rectPath(40, 0, 20, 20), 2)] }),
    ).toEqual([
      [0, 10.5, 40, 10.5],
      [60, 10.5, 100, 10.5],
    ]);
    // A white rule painted over a line does not cut it: both are lines.
    const white = fill(rectPath(40, 0, 2, 20), 2);
    expect(lines({ paths: [stroke([[0, 10, 100, 10]], { order: 1 }), white] })).toEqual([
      [0, 10, 100, 10],
      [41, 0, 41, 20],
    ]);
  });

  it('ignores paths that are only filled, and strokes on a layer that is off', () => {
    const out = run({
      paths: [fill(rectPath(0, 0, 10, 10), 0), stroke([[0, 10, 100, 10]], { layerOn: false })],
    });
    expect(out.strokes).toEqual([]);
    expect(out.hidden.strokes).toBe(1);
  });

  it('cuts a line where a white mask painted later covers it', () => {
    expect(
      lines({ paths: [stroke([[0, 10, 100, 10]], { order: 1 }), fill(rectPath(40, 0, 20, 20), 2)] }),
    ).toEqual([
      [0, 10, 40, 10],
      [60, 10, 100, 10],
    ]);
  });

  it('leaves a line alone when the fill was painted first', () => {
    expect(
      lines({ paths: [fill(rectPath(40, 0, 20, 20), 1), stroke([[0, 10, 100, 10]], { order: 2 })] }),
    ).toEqual([[0, 10, 100, 10]]);
  });

  it('does not let a path hide its own outline when it is filled and stroked', () => {
    const both = stroke(rectPath(0, 0, 50, 50), { order: 4 });
    both.fill = { color: '#ffffff', alpha: 1, evenOdd: false };
    expect(run({ paths: [both] }).strokes).toHaveLength(4);
  });

  it('keeps only the part of a line inside its clip region', () => {
    const clips: RawClip[] = [{ parent: -1, subpaths: [rectPath(50, 50, 200, 200)], evenOdd: false }];
    expect(
      lines({ paths: [stroke([[0, 300, 500, 300], [20, 100, 400, 100]], { clip: 0 })], clips }),
    ).toEqual([[50, 100, 250, 100]]);
  });

  it('clips against an outline with a curved edge', () => {
    // A circle of radius 50 around (100, 100), as four Bézier arcs.
    const k = 27.614;
    const circle: Subpath = [
      [150, 100, 150, 100 + k, 100 + k, 150, 100, 150],
      [100, 150, 100 - k, 150, 50, 100 + k, 50, 100],
      [50, 100, 50, 100 - k, 100 - k, 50, 100, 50],
      [100, 50, 100 + k, 50, 150, 100 - k, 150, 100],
    ];
    const clips: RawClip[] = [{ parent: -1, subpaths: [circle], evenOdd: false }];
    const [line] = run({ paths: [stroke([[0, 100, 300, 100]], { clip: 0 })], clips }).strokes;
    expect(line!.pts[0]).toBeCloseTo(50, 1);
    expect(line!.pts[2]).toBeCloseTo(150, 1);
  });

  it('turns a dash pattern into the dashes that are really drawn', () => {
    const dashed = stroke([[0, 10, 30, 10]]);
    dashed.stroke = { ...solid, dash: [6, 3], dashPhase: 0 };
    expect(lines({ paths: [dashed] })).toEqual([
      [0, 10, 6, 10],
      [9, 10, 15, 10],
      [18, 10, 24, 10],
      [27, 10, 30, 10],
    ]);
  });

  it('honours the dash phase and an odd-length pattern', () => {
    const dashed = stroke([[0, 0, 20, 0]]);
    dashed.stroke = { ...solid, dash: [4], dashPhase: 2 }; // 4 on, 4 off, starting 2 in
    expect(lines({ paths: [dashed] })).toEqual([
      [0, 0, 2, 0],
      [6, 0, 10, 0],
      [14, 0, 18, 0],
    ]);
  });

  it('carries a dash pattern around a corner and restarts it for each subpath', () => {
    const dashed: RawPath = {
      ...stroke([]),
      subpaths: [
        [
          [0, 0, 5, 0],
          [5, 0, 5, 10],
        ],
        [[100, 0, 104, 0]],
      ],
      stroke: { ...solid, dash: [6, 3], dashPhase: 0 },
    };
    expect(lines({ paths: [dashed] })).toEqual([
      [0, 0, 5, 0],
      [5, 0, 5, 1],
      [5, 4, 5, 10],
      [100, 0, 104, 0],
    ]);
  });

  it('keeps a curve whole, and drops one that a mask covers', () => {
    const arc = [0, 0, 0, 20, 20, 40, 40, 40];
    const shown = run({ paths: [stroke([arc], { order: 1 })] });
    expect(shown.strokes).toEqual([{ kind: 'curve', pts: arc, width: 0.5, color: '#000000' }]);
    const hidden = run({ paths: [stroke([arc], { order: 1 }), fill(rectPath(-5, -5, 60, 60), 2)] });
    expect(hidden.strokes).toEqual([]);
    expect(hidden.hidden.strokes).toBe(1);
  });

  it('drops strokes that are fully transparent', () => {
    const ghost = stroke([[0, 10, 100, 10]]);
    ghost.stroke = { ...solid, alpha: 0 };
    expect(run({ paths: [ghost] }).strokes).toEqual([]);
  });

  it('drops the slivers that clipping can leave behind', () => {
    const clips: RawClip[] = [{ parent: -1, subpaths: [rectPath(0, 0, 100.01, 100)], evenOdd: false }];
    expect(lines({ paths: [stroke([[100, 50, 200, 50]], { clip: 0 })], clips })).toEqual([]);
  });
});
