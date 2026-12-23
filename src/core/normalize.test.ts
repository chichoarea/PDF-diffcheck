import { describe, expect, it } from 'vitest';
import type { RawText } from './engine';
import { normalizeString, normalizeTexts as normalize } from './normalize';
import { DEFAULT_PARAMS } from './params';

const normalizeTexts = (items: RawText[]) => normalize(items, DEFAULT_PARAMS.normalize);

const raw = (str: string, x = 0, y = 0, extra: Partial<RawText> = {}): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 8, width: str.length * 6, height: 10 },
  angle: 0,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
  size: 10,
  ...extra,
});

describe('normalizeString', () => {
  it('applies NFKC: full-width digits and letters become ASCII', () => {
    expect(normalizeString('１８２０')).toBe('1820');
    expect(normalizeString('ＡＢＣ')).toBe('ABC');
  });

  it('applies NFKC: half-width katakana composes with its voicing mark', () => {
    expect(normalizeString('ｶﾞﾗｽ')).toBe('ガラス');
  });

  it('applies NFKC: compatibility symbols are expanded', () => {
    expect(normalizeString('㎜')).toBe('mm');
  });

  it('keeps a number in a circle as it is written: 「⑦层」 is not 「7层」', () => {
    expect(normalizeString('持力层为⑦层')).toBe('持力层为⑦层');
    expect(normalizeString('①～⑳、㉑、㊿')).toBe('①~⑳、㉑、㊿');
    // In brackets it says the same as written out.
    expect(normalizeString('⑴ ⑼')).toBe('(1) (9)');
  });

  it('writes a fraction out as one types it: 「5½」 is 5 1/2, not 51/2', () => {
    expect(normalizeString('5½ INCH')).toBe('5 1/2 INCH');
    expect(normalizeString('¾" ⅝"')).toBe('3/4" 5/8"');
    expect(normalizeString('５¼')).toBe('5 1/4');
    expect(normalizeString('1⁄2')).toBe('1/2');
  });

  it('reads the characters of a font that keeps them in the private-use area', () => {
    // A font embedded as "symbolic" has its characters at U+F000 plus their
    // code: a plus sign comes out of the file as U+F02B.
    expect(normalizeString('A \uf02b B \uf03d C')).toBe('A + B = C');
    // Anything else of the private-use area is left alone.
    expect(normalizeString('\ue000\uf0a8')).toBe('\ue000\uf0a8');
  });

  it('keeps ordinary Japanese text as it is', () => {
    expect(normalizeString('筋かい')).toBe('筋かい');
  });

  it('collapses runs of whitespace (including the ideographic space) and trims', () => {
    expect(normalizeString('  910　 \t x  ')).toBe('910 x');
  });

  it('drops the spaces that only spread Japanese text out', () => {
    // Justified labels are written with spaces between the characters, and
    // not with the same ones from one edition to the next.
    expect(normalizeString('ス ト レ ー ナ')).toBe('ストレーナ');
    expect(normalizeString('自 動 エ ア 抜 弁装 置')).toBe(normalizeString('自動 エア 抜 弁装 置'));
    expect(normalizeString('令和 7 年版')).toBe('令和7年版');
    expect(normalizeString('管 : VP')).toBe('管: VP');
  });

  it('keeps the spaces between words', () => {
    expect(normalizeString('FRP TANK 1,000 L')).toBe('FRP TANK 1,000 L');
    expect(normalizeString('GL + 500')).toBe('GL + 500');
  });
});

describe('normalizeTexts', () => {
  it('drops runs that are empty or only whitespace', () => {
    const out = normalizeTexts([raw(''), raw('   '), raw('　'), raw('910')]);
    expect(out.map((t) => t.text)).toEqual(['910']);
  });

  it('orders by position, not by the order in the content stream', () => {
    const a = normalizeTexts([raw('B', 50, 100), raw('C', 10, 200), raw('A', 10, 100)]);
    const b = normalizeTexts([raw('C', 10, 200), raw('A', 10, 100), raw('B', 50, 100)]);
    expect(a.map((t) => t.text)).toEqual(['A', 'B', 'C']);
    expect(b).toEqual(a);
  });

  it('rounds away float noise so equal positions compare equal', () => {
    const [t] = normalizeTexts([raw('x', 100.00000004, 199.99999997)]);
    expect(t!.x).toBe(100);
    expect(t!.y).toBe(200);
  });

  it('normalises the angle into (-180, 180] and removes negative zero', () => {
    const out = normalizeTexts([
      raw('a', 0, 0, { angle: 270 }),
      raw('b', 1, 0, { angle: -180 }),
      raw('c', 2, 0, { angle: -0 }),
    ]);
    expect(out.map((t) => t.angle)).toEqual([-90, 180, 0]);
    expect(Object.is(out[2]!.angle, -0)).toBe(false);
  });

  describe('joins runs that are one text', () => {
    /** A run of `width` points starting at x on the baseline y. */
    const run = (str: string, x: number, width: number, y = 100, extra: Partial<RawText> = {}) =>
      raw(str, x, y, { bbox: { x, y: y - 8, width, height: 10 }, ...extra });
    const texts = (items: RawText[]) => normalizeTexts(items).map((t) => t.text);

    it('when each character was placed on its own, one after the other', () => {
      const out = normalizeTexts([run('(0.8', 100, 19), run('M', 119, 6), run('P', 125, 6), run('a', 131, 6), run(')', 137, 4)]);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ text: '(0.8MPa)', x: 100, y: 100, size: 10 });
      expect(out[0]!.bbox).toEqual({ x: 100, y: 92, width: 41, height: 10 });
    });

    it('whatever order they come in', () => {
      expect(texts([run('P', 125, 6), run(')', 137, 4), run('(0.8', 100, 19), run('a', 131, 6), run('M', 119, 6)])).toEqual(['(0.8MPa)']);
    });

    it('with a space where there is a word gap', () => {
      expect(texts([run('FRP', 100, 18), run('TANK', 121, 24)])).toEqual(['FRP TANK']);
      // …which Japanese text does not keep.
      expect(texts([run('塩ビ', 100, 20), run('管', 123, 10)])).toEqual(['塩ビ管']);
    });

    it('but not across a wide gap: columns and spread-out headings stay apart', () => {
      expect(texts([run('種', 100, 10), run('別', 150, 10)])).toEqual(['種', '別']);
      expect(texts([run('910', 100, 18), run('1820', 125, 24)])).toEqual(['910', '1820']);
    });

    it('but not across a wide gap just because spaces fill it', () => {
      // pdf.js puts a run of spaces between any two runs on a line, however
      // far apart: that is no sign that they are one text.
      const spaces = (x: number, width: number) => run(' ', x, width, 100, { size: 0 });
      expect(texts([run('銅', 100, 12), spaces(112, 78), run('管', 190, 12)])).toEqual(['銅', '管']);
      expect(texts([run('TYPE', 100, 24), spaces(124, 3), run('A', 127, 6)])).toEqual(['TYPE A']);
    });

    it('nor across lines, sizes or directions', () => {
      expect(texts([run('A', 100, 6), run('B', 106, 6, 112)])).toEqual(['A', 'B']);
      expect(texts([run('A', 100, 6), run('B', 106, 6, 100, { size: 7 })])).toEqual(['A', 'B']);
      expect(texts([run('A', 100, 6), run('B', 106, 6, 100, { angle: 90 })])).toEqual(['A', 'B']);
    });

    it('nor when one is written over the other', () => {
      expect(texts([run('ABC', 100, 18), run('XYZ', 101, 18)])).toEqual(['ABC', 'XYZ']);
    });

    it('along the baseline of text that runs upwards or downwards', () => {
      // Turned a quarter: the baseline runs down the page, the box is upright.
      const down = (str: string, y: number, length: number) =>
        raw(str, 100, y, { angle: 90, bbox: { x: 92, y, width: 10, height: length } });
      const out = normalizeTexts([down('B', 106, 6), down('A', 100, 6), down('C', 112, 6)]);
      expect(out.map((t) => t.text)).toEqual(['ABC']);
      expect(out[0]).toMatchObject({ x: 100, y: 100, angle: 90 });
      expect(out[0]!.bbox).toEqual({ x: 92, y: 100, width: 10, height: 18 });
    });
  });
});
