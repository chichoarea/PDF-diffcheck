import { describe, expect, it } from 'vitest';
import { mended, ringAround, spelled, withDrawnIn, wordsNoted } from './drawing';
import { frame, line, ring, word } from './testSheet';

describe('ringAround', () => {
  it('finds the circle around a point, in however many pieces, and a square; not two lines that cross there', () => {
    expect(ringAround({ x: 100, y: 100 }, ring(100, 100, 8), [5, 20])).toBeCloseTo(8, -1);
    expect(ringAround({ x: 100, y: 100 }, frame(92, 92, 16, 16), [5, 20])).not.toBeNull();
    expect(ringAround({ x: 100, y: 100 }, [line(92, 100, 108, 100), line(100, 92, 100, 108)], [5, 20])).toBeNull();
    // Beside its middle, or larger than asked for.
    expect(ringAround({ x: 112, y: 100 }, ring(100, 100, 8), [5, 20])).toBeNull();
    expect(ringAround({ x: 100, y: 100 }, ring(100, 100, 30), [5, 20])).toBeNull();
  });
});

describe('spelled', () => {
  const letters = (text: string, x: number, y: number, dx: number, dy: number) => [...text].map((letter, n) => word(letter, x + n * dx, y + n * dy, 8));
  const read = (...words: ReturnType<typeof word>[]) => spelled(words, 2).map(({ text }) => text);

  it('joins letters that are set apart along a line, each a text of its own', () => {
    expect(read(...letters('平面図', 100, 100, 20, 0), ...letters('質量表', 100, 200, 24, 0), word('柱', 300, 100))).toEqual(['平面図', '質量表']);
    expect(read(...letters('平面図', 100, 100, 40, 0))).toEqual([]);
  });

  it('…not the first letters of texts that stand side by side, each set down the sheet', () => {
    expect(read(...letters('膨張管', 100, 100, 0, 9), ...letters('排水管', 116, 100, 0, 9), ...letters('通気管', 132, 100, 0, 9))).toEqual([]);
    // A form has a name over the other, further off.
    expect(read(...letters('名称', 100, 100, 20, 0), ...letters('縮尺', 100, 120, 20, 0))).toEqual(['名称', '縮尺']);
  });
});

describe('withDrawnIn', () => {
  it('reads a letter that is drawn into empty brackets in them', () => {
    const texts = (...words: ReturnType<typeof word>[]) => withDrawnIn(words).map(({ text }) => text);
    expect(texts(
      word('注', 74, 100, 12), word('( )', 98, 100, 12), word('ア', 103, 100, 10), word('配管が防火区画を貫通する。', 129, 100, 12),
    )).toEqual(['注', '(ア)', '配管が防火区画を貫通する。']);
    expect(texts(word('注( )表示は次による。', 100, 100, 10), word('イ', 114, 100, 8), word('ロ', 200, 130, 8))).toEqual(['注(イ)表示は次による。', 'ロ']);
    expect(texts(word('( )', 98, 100, 12), word('A', 150, 100, 10))).toEqual(['( )', 'A']);
  });
});

describe('mended', () => {
  const after = (
    { bbox: { x, y, width, height } }: ReturnType<typeof word>, text: string, gap: number, size = 10.6,
  ) => word(text, x + width + gap, y + height - size / 2, size);
  it('puts a word together that is broken into texts of about one size', () => {
    const number = word('(10)圧力検', 73, 100, 11);
    const rest = after(number, '出', 0.3);
    const [name, whole, ...others] = mended([after(rest, '器', 0.1), word('名称', 80, 120), rest, number]);
    expect([name!.text, whole!.text, others.length]).toEqual(['名称', '(10)圧力検出器', 0]);
    expect(whole!.bbox).toMatchObject({ x: 73, y: number.bbox.y });
    expect(whole!.bbox.x + whole!.bbox.width).toBeCloseTo(after(rest, '器', 0.1).bbox.x + 10.6, 0);
  });

  it('…not what only stands beside another, or is of another size, or ends where a word may', () => {
    const lid = word('ふた', 100, 100, 11);
    for (const other of [after(lid, '縁塊', 4), after(lid, '縁塊', 0.2, 7), after(lid, 'D10', 0.2)]) expect(mended([lid, other])).toEqual([lid, other]);
  });
});

describe('wordsNoted', () => {
  it('takes what is noted of drawn text for words, level or running up', () => {
    const noted = [
      { str: 'A-A  断 面 図', bbox: { x: 10, y: 20, width: 50, height: 10 } },
      { str: 'STRINGER', bbox: { x: 10, y: 20, width: 8, height: 50 } },
      { str: 'B', bbox: { x: 10, y: 20, width: 4, height: 8 } },
    ];
    expect(wordsNoted(noted)).toEqual([
      { text: 'A-A断面図', bbox: noted[0]!.bbox, angle: 0, size: 10, noted: true },
      { text: 'STRINGER', bbox: noted[1]!.bbox, angle: -90, size: 8, noted: true },
      { text: 'B', bbox: noted[2]!.bbox, angle: 0, size: 8, noted: true },
    ]);
  });

  it('leaves out a note of several lines, text at a slant, and nothing at all', () => {
    const box = { x: 10, y: 20, width: 200, height: 60 };
    expect(wordsNoted([
      { str: 'THESE GENERAL NOTES APPLY UNLESS SPECIFICALLY NOTED OTHERWISE. 2. SPECIFICATIONS', bbox: box },
      { str: 'STRINGER CONN', bbox: { ...box, height: 160 } }, { str: ' ', bbox: box },
    ])).toEqual([]);
    expect(wordsNoted()).toEqual([]);
  });
});
