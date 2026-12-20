import { describe, expect, it } from 'vitest';
import type { PageContent, RawPath, RawText } from './engine';
import { pageSignature, pairPagesByContent } from './pagePairing';

const params = { minSimilarity: 0.2 };

const text = (str: string): RawText => ({
  str,
  x: 0,
  y: 0,
  bbox: { x: 0, y: 0, width: 10, height: 10 },
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

const line = (x0: number, y0: number, x1: number, y1: number): RawPath => ({
  subpaths: [[[x0, y0, x1, y1]]],
  stroke: { width: 0.5, color: '#000000', alpha: 1, dash: [], dashPhase: 0 },
  fill: null,
  order: 0,
  layerOn: true,
  clip: -1,
});

const content = (texts: string[], paths: RawPath[] = []): PageContent => ({
  texts: texts.map(text),
  paths,
  clips: [],
  unplacedTexts: 0,
  images: [],
});

/** A sheet: a header every sheet has, and labels of its own. */
const sheet = (name: string, extra: string[] = []) =>
  pageSignature(content(['HEADER', name, `${name}-a`, `${name}-b`, `${name}-c`, ...extra]));

const pair = (older: string[], newer: string[]) =>
  pairPagesByContent(older.map((n) => sheet(n)), newer.map((n) => sheet(n)), params);

describe('pairPagesByContent', () => {
  it('pairs identical files page by page', () => {
    expect(pair(['A', 'B', 'C'], ['A', 'B', 'C'])).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
      { old: 2, new: 2 },
    ]);
  });

  it('keeps the later pages together when a sheet was taken out', () => {
    expect(pair(['A', 'B', 'C', 'D'], ['A', 'C', 'D'])).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: null },
      { old: 2, new: 1 },
      { old: 3, new: 2 },
    ]);
  });

  it('keeps the later pages together when a sheet was put in', () => {
    expect(pair(['A', 'C', 'D'], ['A', 'B', 'C', 'D'])).toEqual([
      { old: 0, new: 0 },
      { old: null, new: 1 },
      { old: 1, new: 2 },
      { old: 2, new: 3 },
    ]);
  });

  it('follows sheets taken out and put in at different places', () => {
    expect(pair(['A', 'B', 'C', 'D', 'E'], ['A', 'C', 'X', 'D', 'E'])).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: null },
      { old: 2, new: 1 },
      { old: null, new: 2 },
      { old: 3, new: 3 },
      { old: 4, new: 4 },
    ]);
  });

  it('pairs a sheet with the one that took its place, however different', () => {
    expect(pair(['A', 'B', 'C'], ['A', 'X', 'C'])).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
      { old: 2, new: 2 },
    ]);
  });

  it('pairs what is left between two recognised sheets with what is most like it', () => {
    const older = [sheet('A'), sheet('B'), sheet('C'), sheet('D')];
    // C was redrawn (only a little of it is left), B is gone.
    const redrawn = pageSignature(content(['HEADER', 'C', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z']));
    expect(pairPagesByContent(older, [sheet('A'), redrawn, sheet('D')], params)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: null },
      { old: 2, new: 1 },
      { old: 3, new: 2 },
    ]);
  });

  it('compares two files that have nothing in common page by page', () => {
    expect(pair(['A', 'B'], ['X', 'Y', 'Z'])).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
      { old: null, new: 2 },
    ]);
  });

  it('still pairs a sheet whose content was revised', () => {
    const older = [sheet('A'), sheet('B'), sheet('C')];
    const newer = [sheet('A'), sheet('B', ['new note', 'another note']), sheet('C')];
    expect(pairPagesByContent(older, newer, params)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
      { old: 2, new: 2 },
    ]);
  });

  it('is not misled by what every sheet has in common', () => {
    // Without the header the sheets share nothing; with it they still must not pair.
    const older = [sheet('A'), sheet('B')];
    const newer = [sheet('B'), sheet('C')];
    expect(pairPagesByContent(older, newer, params)).toEqual([
      { old: 0, new: null },
      { old: 1, new: 0 },
      { old: null, new: 1 },
    ]);
  });

  it('pairs pages with nothing to read by page number, surplus pages last', () => {
    const blank = () => pageSignature(content([]));
    expect(pairPagesByContent([blank(), blank()], [blank(), blank(), blank()], params)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: 1 },
      { old: null, new: 2 },
    ]);
    expect(pairPagesByContent([blank(), blank()], [blank()], params)).toEqual([
      { old: 0, new: 0 },
      { old: 1, new: null },
    ]);
  });

  it('tells sheets without text apart by their lines', () => {
    const grid = pageSignature(
      content([], [line(0, 0, 100, 0), line(0, 10, 100, 10), line(0, 20, 100, 20), line(0, 30, 100, 30)]),
    );
    const fan = pageSignature(
      content([], [line(0, 0, 30, 40), line(0, 0, 40, 30), line(0, 0, 10, 49), line(0, 0, 49, 10)]),
    );
    expect(pairPagesByContent([grid, fan], [fan], params)).toEqual([
      { old: 0, new: null },
      { old: 1, new: 0 },
    ]);
  });

  it('pairs a sheet with itself wherever on the page it was drawn', () => {
    const at = (dx: number, dy: number) =>
      pageSignature(
        content([], [line(dx, dy, dx + 100, dy), line(dx, dy, dx, dy + 60), line(dx, dy, dx + 30, dy + 40)]),
      );
    expect(pairPagesByContent([at(0, 0)], [at(31, -17)], params)).toEqual([{ old: 0, new: 0 }]);
  });

  it('handles a file without pages', () => {
    expect(pairPagesByContent([], [sheet('A')], params)).toEqual([{ old: null, new: 0 }]);
    expect(pairPagesByContent([sheet('A')], [], params)).toEqual([{ old: 0, new: null }]);
    expect(pairPagesByContent([], [], params)).toEqual([]);
  });
});

describe('pageSignature', () => {
  it('counts each text as it reads after normalisation', () => {
    const signature = pageSignature(content(['ＡＢＣ', 'ABC', '  x   y ', '', '   ']));
    expect([...signature]).toEqual([
      ['t:ABC', 2],
      ['t:x y', 1],
    ]);
  });

  it('uses lines only when there is no text', () => {
    const withText = pageSignature(content(['A'], [line(0, 0, 100, 0)]));
    expect([...withText.keys()]).toEqual(['t:A']);
    const withoutText = pageSignature(content([], [line(0, 0, 100, 0)]));
    expect(withoutText.size).toBe(1);
    expect([...withoutText.keys()][0]).toMatch(/^s:/);
  });
});
