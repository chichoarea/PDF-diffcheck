import { describe, expect, it } from 'vitest';
import { contextOfItems as contextOf, interpretOperators, type TextLine, type TextRun } from './pdfjsGraphics';

// The operator codes pdf.js 6 uses; the interpreter only ever sees this table.
const OPS = {
  setLineWidth: 2,
  setDash: 6,
  setGState: 9,
  save: 10,
  restore: 11,
  transform: 12,
  stroke: 20,
  closeStroke: 21,
  fill: 22,
  eoFill: 23,
  fillStroke: 24,
  eoFillStroke: 25,
  closeFillStroke: 26,
  closeEOFillStroke: 27,
  endPath: 28,
  clip: 29,
  eoClip: 30,
  beginText: 31,
  setCharSpacing: 33,
  setWordSpacing: 34,
  setHScale: 35,
  setLeading: 36,
  setFont: 37,
  setTextRenderingMode: 38,
  moveText: 40,
  setLeadingMoveText: 41,
  setTextMatrix: 42,
  nextLine: 43,
  showText: 44,
  setStrokeColorN: 53,
  setFillColorN: 55,
  setStrokeRGBColor: 58,
  setFillRGBColor: 59,
  shadingFill: 62,
  beginMarkedContent: 69,
  beginMarkedContentProps: 70,
  endMarkedContent: 71,
  paintFormXObjectBegin: 74,
  paintFormXObjectEnd: 75,
  beginGroup: 76,
  endGroup: 77,
  paintImageMaskXObject: 83,
  paintImageXObject: 85,
  paintInlineImageXObject: 86,
  paintImageXObjectRepeat: 88,
  constructPath: 91,
  setStrokeTransparent: 92,
  setFillTransparent: 93,
  rawFillPath: 94,
};

// A page 1000 pt high: user space y up → page y down.
const VIEWPORT = [1, 0, 0, -1, 0, 1000];
const M = 0;
const L = 1;
const C = 2;
const Z = 4;

type Op = [number, ...unknown[]];
const run = (program: Op[], visible: (group: unknown) => boolean = () => true) =>
  interpretOperators(
    { fnArray: program.map((op) => op[0]), argsArray: program.map((op) => op.slice(1)) },
    OPS,
    VIEWPORT,
    visible,
  );
const path = (paint: number, ...data: number[]): Op => [
  OPS.constructPath,
  paint,
  [new Float32Array(data)],
  new Float32Array(4),
];
const glyphs = (text: string): Op => [OPS.showText, [...text].map((unicode) => ({ unicode }))];

describe('interpretOperators: paths', () => {
  it('puts a stroked line into page coordinates with the default style', () => {
    const { paths } = run([path(OPS.stroke, M, 100, 900, L, 300, 900)]);
    expect(paths).toHaveLength(1);
    expect(paths[0]!.subpaths).toEqual([[[100, 100, 300, 100]]]);
    expect(paths[0]!.stroke).toEqual({ width: 1, color: '#000000', alpha: 1, dash: [], dashPhase: 0 });
    expect(paths[0]!.fill).toBeNull();
    expect(paths[0]).toMatchObject({ order: 0, layerOn: true, clip: -1 });
  });

  it('applies the current transform, and undoes it on restore', () => {
    const { paths } = run([
      [OPS.save],
      [OPS.transform, 2, 0, 0, 2, 10, 20],
      [OPS.setLineWidth, 0.5],
      [OPS.setDash, [3, 1], 1],
      path(OPS.stroke, M, 0, 0, L, 50, 0),
      [OPS.restore],
      path(OPS.stroke, M, 0, 0, L, 50, 0),
    ]);
    expect(paths[0]!.subpaths).toEqual([[[10, 980, 110, 980]]]);
    // Width and dashes are lengths: they scale with the transform.
    expect(paths[0]!.stroke).toMatchObject({ width: 1, dash: [6, 2], dashPhase: 2 });
    expect(paths[1]!.subpaths).toEqual([[[0, 1000, 50, 1000]]]);
    expect(paths[1]!.stroke).toMatchObject({ width: 1, dash: [] });
  });

  it('closes a rectangle and keeps curves as curves', () => {
    const { paths } = run([
      path(OPS.stroke, M, 0, 0, L, 10, 0, L, 10, 10, L, 0, 10, Z),
      path(OPS.stroke, M, 0, 0, C, 0, 10, 10, 20, 20, 20),
    ]);
    expect(paths[0]!.subpaths[0]).toHaveLength(4);
    expect(paths[0]!.subpaths[0]![3]).toEqual([0, 990, 0, 1000]);
    expect(paths[1]!.subpaths).toEqual([[[0, 1000, 0, 990, 10, 980, 20, 980]]]);
  });

  it('starts a new subpath at every move and after a close', () => {
    const { paths } = run([
      path(OPS.stroke, M, 0, 0, L, 10, 0, M, 50, 0, L, 60, 0, L, 60, 10, Z, L, 50, 30),
    ]);
    expect(paths[0]!.subpaths.map((s) => s.length)).toEqual([1, 3, 1]);
    expect(paths[0]!.subpaths[2]).toEqual([[50, 1000, 50, 970]]);
  });

  it('records colour, alpha and the fill rule', () => {
    const { paths } = run([
      [OPS.setFillRGBColor, '#FFFFFF'],
      [OPS.setStrokeRGBColor, 255, 0, 0],
      [OPS.setGState, [['CA', 0.5], ['ca', 0.25], ['LW', 3]]],
      path(OPS.eoFillStroke, M, 0, 0, L, 10, 0, L, 10, 10, Z),
      path(OPS.fill, M, 0, 0, L, 10, 0, L, 10, 10, Z),
    ]);
    expect(paths[0]!.fill).toEqual({ color: '#ffffff', alpha: 0.25, evenOdd: true });
    expect(paths[0]!.stroke).toMatchObject({ color: '#ff0000', alpha: 0.5, width: 3 });
    expect(paths[1]!.fill).toMatchObject({ evenOdd: false });
    expect(paths[1]!.stroke).toBeNull();
  });

  it('reports a pattern fill as no solid colour, and skips transparent paint', () => {
    const { paths } = run([
      [OPS.setFillColorN, 'p1'],
      path(OPS.fill, M, 0, 0, L, 10, 0, L, 10, 10, Z),
      [OPS.setFillTransparent],
      [OPS.setStrokeTransparent],
      path(OPS.fillStroke, M, 0, 0, L, 10, 0, L, 10, 10, Z),
    ]);
    expect(paths).toHaveLength(1);
    expect(paths[0]!.fill!.color).toBeNull();
  });

  it('numbers what is painted in painting order, images included', () => {
    const { paths, runs } = run([
      path(OPS.stroke, M, 0, 0, L, 10, 0),
      glyphs('A'),
      [OPS.paintImageXObject, 'img1', 10, 10],
      path(OPS.endPath, M, 0, 0, L, 10, 0), // not painted: takes no turn
      path(OPS.fill, M, 0, 0, L, 10, 0, L, 10, 10, Z),
    ]);
    expect(paths.map((p) => p.order)).toEqual([0, 3]);
    expect(runs[0]!.order).toBe(1);
  });
});

describe('interpretOperators: pictures', () => {
  it('records where a picture is painted: the unit square under the transform', () => {
    const { images } = run([
      [OPS.save],
      [OPS.transform, 200, 0, 0, 100, 50, 300],
      [OPS.paintImageXObject, 'img1', 1200, 600],
      [OPS.restore],
      [OPS.save],
      [OPS.transform, 0, 40, -30, 0, 100, 100], // turned a quarter
      [OPS.paintImageMaskXObject, { data: 'mask' }],
      [OPS.restore],
    ]);
    // y up in the file, down on the page.
    expect(images).toEqual([
      { x: 50, y: 600, width: 200, height: 100 },
      { x: 70, y: 860, width: 30, height: 40 },
    ]);
  });

  it('records each copy of a picture painted many times', () => {
    const { images } = run([[OPS.paintImageXObjectRepeat, 'tile', 10, 20, [0, 0, 100, 0]]]);
    expect(images).toEqual([
      { x: 0, y: 980, width: 10, height: 20 },
      { x: 100, y: 980, width: 10, height: 20 },
    ]);
  });

  it('keeps only what the clip lets through, and nothing in a layer that is off', () => {
    const { images } = run(
      [
        [OPS.save],
        path(OPS.endPath, M, 0, 0, L, 100, 0, L, 100, 100, L, 0, 100, Z),
        [OPS.clip],
        path(OPS.endPath, M, 0, 0, L, 100, 0, L, 100, 100, L, 0, 100, Z),
        [OPS.transform, 1000, 0, 0, 1000, 0, 0],
        [OPS.paintImageXObject, 'big', 10, 10],
        [OPS.restore],
        [OPS.beginMarkedContentProps, 'OC', 'hidden'],
        [OPS.paintImageXObject, 'off', 10, 10],
        [OPS.endMarkedContent],
      ],
      (group) => group !== 'hidden',
    );
    expect(images).toEqual([{ x: 0, y: 900, width: 100, height: 100 }]);
  });

  it('does not take a shading for a picture', () => {
    expect(run([[OPS.shadingFill, 'sh1']]).images).toEqual([]);
  });
});

describe('interpretOperators: clipping', () => {
  it('clips what follows, not the path that defines the clip', () => {
    const { paths, clips } = run([
      [OPS.clip],
      path(OPS.stroke, M, 0, 0, L, 100, 0, L, 100, 100, L, 0, 100, Z),
      path(OPS.stroke, M, 0, 50, L, 500, 50),
    ]);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ parent: -1, evenOdd: false });
    expect(paths.map((p) => p.clip)).toEqual([-1, 0]);
  });

  it('nests clips and drops them on restore', () => {
    const { paths, clips } = run([
      [OPS.clip],
      path(OPS.endPath, M, 0, 0, L, 100, 0, L, 100, 100, Z),
      [OPS.save],
      [OPS.eoClip],
      path(OPS.endPath, M, 0, 0, L, 50, 0, L, 50, 50, Z),
      path(OPS.stroke, M, 0, 0, L, 1, 1),
      [OPS.restore],
      path(OPS.stroke, M, 0, 0, L, 1, 1),
    ]);
    expect(clips.map((c) => [c.parent, c.evenOdd])).toEqual([
      [-1, false],
      [0, true],
    ]);
    expect(paths.map((p) => p.clip)).toEqual([1, 0]);
  });

  it('clips a form XObject to its box, under its matrix', () => {
    const { paths, clips } = run([
      [OPS.paintFormXObjectBegin, [1, 0, 0, 1, 100, 100], [0, 0, 50, 20]],
      path(OPS.stroke, M, 0, 0, L, 500, 0),
      [OPS.paintFormXObjectEnd],
      path(OPS.stroke, M, 0, 0, L, 500, 0),
    ]);
    expect(paths[0]!.subpaths).toEqual([[[100, 900, 600, 900]]]);
    expect(paths.map((p) => p.clip)).toEqual([0, -1]);
    const corners = clips[0]!.subpaths[0]!.map((piece) => [piece[0], piece[1]]);
    expect(corners).toEqual([
      [100, 900],
      [150, 900],
      [150, 880],
      [100, 880],
    ]);
  });

  it('clips a transparency group to its box', () => {
    const { paths, clips } = run([
      [OPS.beginGroup, { bbox: [0, 0, 10, 10], matrix: [1, 0, 0, 1, 5, 5] }],
      [OPS.paintFormXObjectBegin, [1, 0, 0, 1, 5, 5], null],
      path(OPS.stroke, M, 0, 0, L, 1, 1),
      [OPS.paintFormXObjectEnd],
      [OPS.endGroup],
      path(OPS.stroke, M, 0, 0, L, 1, 1),
    ]);
    expect(clips).toHaveLength(1);
    expect(clips[0]!.subpaths[0]![0]).toEqual([5, 995, 15, 995]);
    expect(paths.map((p) => p.clip)).toEqual([0, -1]);
  });
});

describe('interpretOperators: fills that what is under them shows through', () => {
  const box = () => path(OPS.fill, M, 0, 0, L, 9, 0, L, 9, 9, L, 0, 9, Z);
  const from = (list: Op[]) => run(list).paths.map((p) => p.fill!.hidesFrom);

  it('says of one in a blend mode or under a soft mask that it hides nothing, until that ends', () => {
    expect(
      from([
        box(),
        [OPS.save],
        [OPS.setGState, [['BM', 'darken']]],
        box(),
        [OPS.restore],
        box(),
        [OPS.setGState, [['SMask', { subtype: 'Alpha' }]]],
        box(),
        [OPS.setGState, [['SMask', false], ['BM', 'source-over']]],
        box(),
      ]),
    ).toEqual([undefined, 1, undefined, 3, undefined]);
  });

  it('lets one in such a group hide only what is in the group', () => {
    const group = (...inside: Op[]): Op[] => [[OPS.beginGroup, {}], ...inside, [OPS.endGroup]];
    const [multiply, normal]: Op[] = [[OPS.setGState, [['BM', 'multiply']]], [OPS.setGState, [['BM', 'source-over']]]];
    expect(from([box(), multiply!, ...group(box(), box()), normal!, ...group(box()), box()])).toEqual([undefined, 1, 1, undefined, undefined]);
    // A group that is laid over the page half transparent; and one that is a soft mask and not painted at all.
    expect(from([box(), [OPS.setGState, [['ca', 0.5]]], ...group([OPS.setGState, [['ca', 1]]], box())])).toEqual([undefined, 1]);
    expect(from([box(), [OPS.beginGroup, { smask: { subtype: 'Luminosity' } }], box(), [OPS.endGroup], box()])).toEqual([undefined, 1, undefined]);
  });
});

describe('interpretOperators: layers and text', () => {
  const layer = (id: string): Op => [OPS.beginMarkedContentProps, 'OC', { type: 'OCG', id }];

  it('marks what is drawn inside a layer that is off', () => {
    const { paths, runs } = run(
      [
        layer('on'),
        path(OPS.stroke, M, 0, 0, L, 1, 1),
        [OPS.endMarkedContent],
        layer('off'),
        path(OPS.stroke, M, 0, 0, L, 1, 1),
        glyphs('draft'),
        [OPS.beginMarkedContentProps, 'Span', {}],
        path(OPS.stroke, M, 0, 0, L, 1, 1),
        [OPS.endMarkedContent],
        [OPS.endMarkedContent],
        path(OPS.stroke, M, 0, 0, L, 1, 1),
      ],
      (group) => (group as { id: string }).id === 'on',
    );
    expect(paths.map((p) => p.layerOn)).toEqual([true, false, false, true]);
    expect(runs[0]).toMatchObject({ chars: 'draft', layerOn: false });
  });

  it('survives save and restore across a layer boundary', () => {
    const { paths } = run(
      [[OPS.save], layer('off'), [OPS.restore], path(OPS.stroke, M, 0, 0, L, 1, 1), [OPS.endMarkedContent]],
      () => false,
    );
    expect(paths[0]!.layerOn).toBe(false);
  });

  it('reads the characters of shown text and whether they are painted', () => {
    const { runs } = run([
      [OPS.showText, [{ unicode: '9' }, -120, { unicode: '1' }, { unicode: '0' }]],
      [OPS.setTextRenderingMode, 3],
      glyphs('hidden'),
      [OPS.setTextRenderingMode, 0],
      [OPS.setGState, [['ca', 0]]],
      glyphs('ghost'),
    ]);
    expect(runs.map((r) => [r.chars, r.invisible])).toEqual([
      ['910', false],
      ['hidden', true],
      ['ghost', true],
    ]);
  });
});

describe('interpretOperators: where each character stands', () => {
  /** Glyphs of 0.5 em, but for 「i」 (0.2) and "m" (0.8); a number moves the next one closer by that many thousandths. */
  const shown = (...parts: (string | number)[]): Op => [
    OPS.showText,
    parts.flatMap((part): unknown[] =>
      typeof part === 'number' ? [part] : [...part].map((unicode) => ({ unicode, width: unicode === 'i' ? 200 : unicode === 'm' ? 800 : 500, isSpace: unicode === ' ' })),
    ),
  ];
  const at = (x: number, y: number): Op => [OPS.setTextMatrix, new Float32Array([1, 0, 0, 1, x, y])];
  const letters = (...program: Op[]) => run([[OPS.beginText], [OPS.setFont, 'f', 10], ...program]).runs.map((one) => one.letters?.map((letter) => letter.map((v) => Math.round(v * 100) / 100)));

  it('by the width of each, on the baseline', () => {
    expect(letters(at(100, 700), shown('im1'))).toEqual([[[100, 300, 102, 300], [102, 300, 110, 300], [110, 300, 115, 300]]]);
  });

  it('…with what is set between them: kerning, letter spacing, word spacing, and narrow type', () => {
    expect(letters(at(0, 1000), shown('1', -120, '1', 200, '1'))[0]).toEqual([[0, 0, 5, 0], [6.2, 0, 11.2, 0], [9.2, 0, 14.2, 0]]);
    expect(letters(at(0, 1000), [OPS.setCharSpacing, 1], [OPS.setWordSpacing, 3], shown('1 1'))[0]).toEqual([[0, 0, 5, 0], [6, 0, 11, 0], [15, 0, 20, 0]]);
    expect(letters(at(0, 1000), [OPS.setHScale, 50], [OPS.setCharSpacing, 2], shown('11'))[0]).toEqual([[0, 0, 2.5, 0], [3.5, 0, 6, 0]]);
  });

  it('…going on where the show before it ended, or where it was moved to', () => {
    const out = letters(at(100, 700), shown('1'), shown('1'), [OPS.moveText, 50, -20], shown('1'), [OPS.setLeading, 12], [OPS.nextLine], shown('1'), [OPS.setLeadingMoveText, 0, -30], shown('1'), [OPS.nextLine], shown('1'));
    expect(out.map((one) => one![0]!.slice(0, 2))).toEqual([[100, 300], [105, 300], [150, 320], [150, 332], [150, 362], [150, 392]]);
  });

  it('…under every transform, and each text begins anew', () => {
    const turned: Op[] = [[OPS.save], [OPS.transform, 0, 2, -2, 0, 300, 400], [OPS.beginText], at(10, 5), shown('1'), [OPS.restore], [OPS.beginText], shown('1')];
    expect(letters(at(100, 700), ...turned)).toEqual([[[290, 580, 290, 570]], [[0, 1000, 5, 1000]]]);
  });

  it('takes a ligature apart evenly, and says nothing of vertical writing or of glyphs of unknown width', () => {
    const show = (...list: unknown[]): Op => [OPS.showText, list];
    expect(letters(at(0, 1000), show({ unicode: 'ffi', width: 900 }))[0]).toEqual([[0, 0, 3, 0], [3, 0, 6, 0], [6, 0, 9, 0]]);
    expect(letters(at(0, 1000), show({ unicode: '室', width: 1000, vmetric: [-1000, 500, 880] }))).toEqual([undefined]);
    expect(letters(at(0, 1000), show({ unicode: '1' }))).toEqual([undefined]);
  });
});

describe('contextOfItems', () => {
  const textRun = (chars: string, order: number, over: Partial<TextRun> = {}): TextRun => ({
    chars,
    order,
    invisible: false,
    layerOn: true,
    clip: -1,
    ...over,
  });
  /** An item as it lies: by itself, nothing but what it says. */
  const item = (str: string, over: Partial<TextLine> = {}): TextLine => ({ str, x: 0, y: 0, angle: 0, size: 10, length: 0, ...over });
  const contextOfItems = (items: readonly (string | TextLine)[], runs: readonly TextRun[]) => contextOf(items.map((one) => (typeof one === 'string' ? item(one) : one)), runs);

  it('matches items to operations one to one', () => {
    const out = contextOfItems(['910', '筋かい'], [textRun('910', 4), textRun('筋かい', 7, { clip: 2 })]);
    expect(out).toEqual([
      { order: 4, layerOn: true, clip: -1, invisible: false },
      { order: 7, layerOn: true, clip: 2, invisible: false },
    ]);
  });

  it('follows items that join several operations or split one', () => {
    const runs = [textRun('plain', 1), textRun('joined', 2), textRun('間仕切壁 新設', 3, { invisible: true })];
    const out = contextOfItems(['plainjoined', '間仕切壁', '新設'], runs);
    expect(out.map((c) => c?.order)).toEqual([2, 3, 3]);
    expect(out.map((c) => c?.invisible)).toEqual([false, true, true]);
  });

  it('ignores whitespace on either side, and gives nothing for empty items', () => {
    const out = contextOfItems(['a b', ' ', 'c'], [textRun('a', 1), textRun(' b ', 2), textRun('c', 3)]);
    expect(out.map((c) => c?.order ?? null)).toEqual([2, null, 3]);
  });

  it('calls a joined item visible if any part of it is', () => {
    const out = contextOfItems(['AB'], [textRun('A', 1, { invisible: true, layerOn: false }), textRun('B', 2)]);
    expect(out[0]).toMatchObject({ invisible: false, layerOn: true });
  });

  it('keeps the clip of each part of a joined item, with how far along the item the part reaches', () => {
    const runs = [
      textRun('支持要領', 1, { clip: 3 }),
      textRun('(一)', 2, { clip: 4 }),
      textRun('参照。', 3, { clip: 5 }),
    ];
    const [out] = contextOfItems(['支持要領(一)参照。'], runs);
    expect(out).toMatchObject({ order: 3, clip: 3 });
    expect(out!.clips!.map(({ clip }) => clip)).toEqual([3, 4, 5]);
    const [first, second, third] = out!.clips!;
    expect(first!.from).toBe(0);
    expect(first!.to).toBeCloseTo(second!.from);
    expect(second!.to).toBeCloseTo(third!.from);
    expect(third!.to).toBe(1);
    // A bracket is narrower than a character of Japanese.
    expect(first!.to).toBeGreaterThan(0.4);
    expect(first!.to).toBeLessThan(0.5);
  });

  it('leaves out of these the parts that paint nothing, and says nothing of them where one clip is over all', () => {
    const hidden = contextOfItems(['ABC'], [textRun('A', 1, { clip: 1, invisible: true }), textRun('B', 2, { clip: 2, layerOn: false }), textRun('C', 3, { clip: 7 })]);
    expect(hidden[0]!.clips!.map(({ clip }) => clip)).toEqual([7]);
    const one = contextOfItems(['AB'], [textRun('A', 1, { clip: 4 }), textRun('B', 2, { clip: 4 })]);
    expect(one).toEqual([{ order: 2, layerOn: true, clip: 4, invisible: false }]);
  });

  const hundredths = (edges: readonly number[] | undefined) => edges?.map((edge) => Math.round(edge * 100));
  /** Characters one after the other from x on, each as wide as told. */
  const set = (x: number, ...widths: number[]): TextRun['letters'] =>
    widths.map((width, n) => {
      const from = x + widths.slice(0, n).reduce((sum, one) => sum + one, 0);
      return [from, 50, from + width, 50] as const;
    });

  it('tells where in an item each character begins, and where the last ends', () => {
    // "GRADE 80": the letters are wider than the digits; the space is what is left between them.
    const [out] = contextOfItems([item('GRA 80', { x: 100, y: 50, length: 40 })], [textRun('GRA 80', 1, { letters: set(100, 8, 8, 6, 4, 7, 7) })]);
    expect(hundredths(out!.edges)).toEqual([0, 20, 40, 55, 65, 83, 100]);
  });

  it('…also of one painted in several goes, set apart by no more than where they are', () => {
    const runs = [textRun('GRA', 1, { letters: set(100, 8, 8, 6), clip: 3 }), textRun('80', 2, { letters: set(126, 7, 7), clip: 4 })];
    const [out] = contextOfItems([item('GRA 80', { x: 100, y: 50, length: 40 })], runs);
    expect(hundredths(out!.edges)).toEqual([0, 20, 40, 55, 65, 83, 100]);
    // The clip of each reaches as far as it does.
    expect(out!.clips).toEqual([{ from: 0, to: 0.65, clip: 3 }, { from: 0.65, to: 1, clip: 4 }]);
  });

  it('…and of one that ends with a space, which has what room is left', () => {
    const [out] = contextOfItems([item('80 ', { x: 100, y: 50, length: 20 })], [textRun('80', 1, { letters: set(100, 7, 7) })]);
    expect(hundredths(out!.edges)).toEqual([0, 35, 70, 100]);
    // More than a space is not what is left.
    expect(contextOfItems([item('80 ', { x: 100, y: 50, length: 40 })], [textRun('80', 1, { letters: set(100, 7, 7) })])[0]!.edges).toBeUndefined();
  });

  it('…and of one that reads up the page', () => {
    const up = [[50, 100, 50, 90], [50, 90, 50, 85], [50, 85, 50, 80]] as const;
    const [out] = contextOfItems([item('m1i', { x: 50, y: 100, angle: -90, length: 20 })], [textRun('m1i', 1, { letters: up })]);
    expect(hundredths(out!.edges)).toEqual([0, 50, 75, 100]);
  });

  it('…but not where that is no place in the item, or no one knows', () => {
    const runs = (letters: TextRun['letters']) => [textRun('80', 1, { letters })];
    const edges = (line: Partial<TextLine>, letters: TextRun['letters']) => contextOfItems([item('80', { x: 100, y: 50, length: 14, ...line })], runs(letters))[0]!.edges;
    expect(edges({}, set(100, 7, 7))).toEqual([0, 0.5, 1]);
    expect(edges({}, undefined)).toBeUndefined();
    expect(edges({ length: 0 }, set(100, 7, 7))).toBeUndefined();
    expect(edges({ length: 28 }, set(100, 7, 7))).toBeUndefined();
    expect(edges({ x: 90 }, set(100, 7, 7))).toBeUndefined();
    expect(edges({ angle: 90 }, set(100, 7, 7))).toBeUndefined();
  });

  it('skips operations that produced no item and carries on', () => {
    const out = contextOfItems(['X1', 'Y1'], [textRun('X1', 1), textRun('???', 2), textRun('Y1', 3)]);
    expect(out.map((c) => c?.order)).toEqual([1, 3]);
  });

  it('gives null where the characters do not line up, and recovers after', () => {
    const out = contextOfItems(['X1', 'ZZ', 'Y1'], [textRun('X1', 1), textRun('Y1', 3)]);
    expect(out.map((c) => c?.order ?? null)).toEqual([1, null, 3]);
  });
});
