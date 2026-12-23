import { describe, expect, it } from 'vitest';
import { diffText } from './diffText';
import type { TextEntity } from './normalize';
import { DEFAULT_PARAMS } from './params';

const P = DEFAULT_PARAMS.text;
const DIAGONAL = Math.hypot(1190.55, 841.89);

/** Left-aligned text: baseline starts at (x, y). */
const t = (text: string, x: number, y: number, size = 10, angle = 0): TextEntity => ({
  text,
  x,
  y,
  bbox: { x, y: y - size * 0.8, width: text.length * size * 0.6, height: size },
  angle,
  size,
});

/** Text centred on cx: its start moves when its length changes. */
const centred = (text: string, cx: number, y: number, size = 10): TextEntity => {
  const width = text.length * size * 0.6;
  return t(text, cx - width / 2, y, size);
};

/** Read from the top down, beginning at (x, y). */
const turned = (text: string, x: number, y: number, size = 10): TextEntity => ({
  text,
  x,
  y,
  bbox: { x: x - size * 0.2, y, width: size, height: text.length * size * 0.6 },
  angle: -90,
  size,
});

const run = (older: readonly TextEntity[], newer: readonly TextEntity[], params = P) =>
  diffText(older, newer, DIAGONAL, params);

/** The old page redrawn at `scale` and shifted: where the alignment puts it. */
const aligned = (items: TextEntity[], scale: number, dx: number, dy: number): TextEntity[] =>
  items.map((x) => t(x.text, x.x * scale + dx, x.y * scale + dy, x.size * scale, x.angle));

const names = (items: TextEntity[], indices: number[]) => indices.map((i) => items[i]!.text);

describe('diffText', () => {
  it('reports nothing for identical pages', () => {
    const page = [t('X1', 10, 10), t('910', 50, 50), t('筋かい', 80, 90)];
    const d = run(page, page.map((x) => ({ ...x })));
    expect(d.unchanged).toHaveLength(3);
    expect([d.moved, d.changed, d.removed, d.added]).toEqual([[], [], [], []]);
  });

  it('ignores jitter below the position tolerance', () => {
    const d = run([t('910', 50, 50)], [t('910', 50.2, 49.8)]);
    expect(d.unchanged).toEqual([[0, 0]]);
  });

  it('reads different content at the same place as a change: 910 → 1820', () => {
    const d = run([t('910', 50, 50)], [t('1820', 50, 50)]);
    expect(d.changed).toEqual([[0, 0]]);
    expect([d.removed, d.added, d.moved]).toEqual([[], [], []]);
  });

  it('reads a centred label whose length changed as a change, not delete + add', () => {
    const d = run([centred('910', 300, 50)], [centred('1820', 300, 50)]);
    expect(d.changed).toEqual([[0, 0]]);
  });

  it('reports text that is gone and text that is new', () => {
    const older = [t('X1', 10, 10), t('筋かい', 80, 90)];
    const newer = [t('X1', 10, 10), t('間仕切壁 新設', 400, 300)];
    const d = run(older, newer);
    expect(names(older, d.removed)).toEqual(['筋かい']);
    expect(names(newer, d.added)).toEqual(['間仕切壁 新設']);
    expect(d.changed).toEqual([]);
  });

  it('classifies the same content at another position as moved only', () => {
    const d = run([t('NOTE: SEE S-102', 100, 100)], [t('NOTE: SEE S-102', 117, 88)]);
    expect(d.moved).toEqual([[0, 0]]);
    expect([d.changed, d.removed, d.added]).toEqual([[], [], []]);
  });

  it('treats a move across the whole sheet as a move too', () => {
    const d = run([t('NOTE', 20, 20)], [t('NOTE', 1100, 800)]);
    expect(d.moved).toEqual([[0, 0]]);
  });

  it('keeps an unmoved label with its twin and moves only the other one', () => {
    const older = [t('1820', 100, 100), t('1820', 200, 100)];
    const newer = [t('1820', 150, 100), t('1820', 200, 100)];
    const d = run(older, newer);
    expect(d.unchanged).toEqual([[1, 1]]);
    expect(d.moved).toEqual([[0, 0]]);
  });

  it('pairs moved twins by least total distance, where nearest-first would be wrong', () => {
    // Nearest-first takes b→c (1) and is left with a→d (10): total 11.
    // The optimum is a→c (3) + b→d (6): total 9.
    const older = [t('1820', 0, 100), t('1820', 4, 100)];
    const newer = [t('1820', 3, 100), t('1820', 10, 100)];
    const d = run(older, newer);
    expect(d.moved).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('does not chain: near A and near B does not make three labels one', () => {
    // Only one of the two new labels can be "the same" as the old one.
    const d = run([t('A', 0, 0)], [t('A', 0.4, 0), t('A', 0.8, 0)]);
    expect(d.unchanged).toEqual([[0, 0]]);
    expect(d.added).toEqual([1]);
  });

  it('prefers the visible reading: replaced in place, plus an addition elsewhere', () => {
    // 910 could have "moved" far away while 1820 appeared, but that reading
    // would hide the change in the folded list.
    const older = [t('910', 50, 50)];
    const newer = [t('1820', 50, 50), t('910', 600, 400)];
    const d = run(older, newer);
    expect(d.changed).toEqual([[0, 0]]);
    expect(names(newer, d.added)).toEqual(['910']);
    expect(d.moved).toEqual([]);
  });

  it('reports the same content redrawn at another size as a change', () => {
    const d = run([t('筋かい', 80, 90, 7)], [t('筋かい', 80, 90, 9)]);
    expect(d.changed).toEqual([[0, 0]]);
    expect(d.unchanged).toEqual([]);
  });

  it('reports the same content redrawn at another angle as a change', () => {
    const upright = t('X1', 80, 90, 10, 0);
    const turned: TextEntity = { ...t('X1', 80, 90, 10, 90), bbox: upright.bbox };
    const d = run([upright], [turned]);
    expect(d.changed).toEqual([[0, 0]]);
  });

  it('does not pair unrelated text that merely sits nearby', () => {
    const d = run([t('X1', 50, 50)], [t('Y1', 50, 80)]);
    expect(d.changed).toEqual([]);
    expect(d.removed).toEqual([0]);
    expect(d.added).toEqual([0]);
  });

  // 「ダブルナット → ウ」 where the figure was laid out anew, and 「圧縮記帳 → 16,276」 where a table was.
  it('does not take a label for one it has nothing in common with, only because that lies over it', () => {
    for (const [was, is] of [
      [t('ダブルナット', 376, 325), t('ウ', 399, 327)],
      [t('圧縮記帳', 50, 50), t('16,276', 58, 50)],
      [t('6.', 50, 50), t('平成', 50, 55)],
      // Upright: the line goes down the page.
      [turned('ダブルナット', 50, 50), turned('ウ', 50, 70)],
    ] as const) {
      const d = run([was], [is]);
      expect([d.changed, d.removed, d.added]).toEqual([[], [0], [0]]);
    }
  });

  it('…but does where it is set in the place of that', () => {
    for (const [was, is] of [
      [t('A', 50, 50), t('B', 50, 50)],
      [t('TBD', 50, 50), t('3,500', 50, 50)],
      // From the same point, to the same point, or around it.
      [t('设备间', 50, 50), t('变配电室', 50, 50)],
      [t('设备间', 56, 50), t('变配电室', 50, 50)],
      [centred('设备间', 50, 50), centred('变配电室', 50, 50)],
      [turned('设备间', 50, 50), turned('变配电室', 50, 50)],
      // At any other angle: from the same point.
      [t('设备间', 50, 50, 10, 30), t('变配电室', 50, 50, 10, 30)],
      // Anywhere near, where some of it is the same, or both are figures.
      [t('立面', 50, 50), t('断面', 53, 52)],
      [t('910', 50, 50), t('1,820', 53, 52)],
    ] as const) {
      expect(run([was], [is]).changed).toEqual([[0, 0]]);
    }
  });

  it('…nor where the one or the other is still on the sheet, elsewhere', () => {
    // 「イ」 was set a little smaller, and now stands where another label was.
    const older = [centred('ダブルナット', 400, 325), t('イ', 340, 340, 10)];
    const newer = [centred('イ', 400, 325, 11)];
    const d = run(older, newer);
    expect([d.changed, d.removed]).toEqual([[[1, 0]], [0]]);
    const back = run(newer, older);
    expect([back.changed, back.added]).toEqual([[[0, 1]], [0]]);
  });

  describe('the figures of a row of dimensions, each in the middle between its ticks', () => {
    /** The figures of a chain of dimensions, 0.1 point to a unit, beginning at 100; `down`: a chain that goes down the page. */
    const chain = (spans: readonly (number | string)[], across = 50, down = false) => {
      let at = 100;
      return spans.map((span) => {
        const [length, text] = typeof span === 'number' ? [span / 10, span.toLocaleString('en-US')] : [Number(/\d+/.exec(span)![0]) / 10, span];
        const middle = at + length / 2;
        at += length;
        return down ? turned(text, across, middle - text.length * 3) : centred(text, middle, across);
      });
    };
    const told = (older: TextEntity[], newer: TextEntity[]) => {
      const d = run(older, newer);
      return [d.changed.map(([i, j]) => `${older[i]!.text} → ${newer[j]!.text}`).sort(), names(older, d.removed), names(newer, d.added)];
    };

    it('are changes where a wall between two of them stands elsewhere now', () => {
      for (const down of [false, true]) {
        const [was, now] = [[1820, 910, 1365, 2275, 910], [1820, 910, 1820, 1820, 910]].map((spans) => chain(spans, 50, down)) as [TextEntity[], TextEntity[]];
        expect(told(was, now)).toEqual([['1,365 → 1,820', '2,275 → 1,820'], [], []]);
        expect(told(now, was)).toEqual([['1,820 → 1,365', '1,820 → 2,275'], [], []]);
      }
      // At the end of a row, and with letters that stayed.
      expect(told(chain([1820, 910]), chain([1820, 1365]))).toEqual([['910 → 1,365'], [], []]);
      expect(told(chain([1820, 'φ600']), chain([1820, 'φ1100']))).toEqual([['φ600 → φ1100'], [], []]);
    });

    it('are none where one became two: nothing says which of them it is', () => {
      expect(told(chain([1820, 1000, 1820]), chain([1820, 600, 400, 1820]))).toEqual([[], ['1,000'], ['600', '400']]);
    });

    it('are none on another line, beyond a figure that stayed, further off, or of another kind', () => {
      const other = [t('910', 100, 50), t('1,365', 130, 62)];
      expect(told([other[0]!], [other[1]!])).toEqual([[], ['910'], ['1,365']]);
      const row = (first: string, last: string) => [first && t(first, 100, 50), t('5', 122, 50), last && t(last, 132, 50)].filter((one) => one !== '');
      expect(told(row('910', ''), row('', '1,365'))).toEqual([[], ['910'], ['1,365']]);
      expect(told([t('910', 100, 50)], [t('1,365', 170, 50)])).toEqual([[], ['910'], ['1,365']]);
      expect(told([t('910', 100, 50)], [t('φ365', 125, 50)])).toEqual([[], ['910'], ['φ365']]);
      expect(told([t('洋室', 100, 50)], [t('和室', 125, 50)])).toEqual([[], ['洋室'], ['和室']]);
    });
  });

  it('knows a label whose letters are only set with other spaces between them', () => {
    const d = run([t('100 - 200', 50, 50), t('JASS18', 80, 90)], [t('100-200', 50, 50), t('JASS 18', 80, 90)]);
    expect([d.moved, d.changed, d.removed, d.added]).toEqual([[[0, 0], [1, 1]], [], [], []]);
    // …but two figures are not one.
    expect(run([t('1 200', 50, 50)], [t('1200', 50, 50)]).changed).toEqual([[0, 0]]);
  });

  it('accounts for every item exactly once', () => {
    const older = [t('a', 0, 0), t('b', 50, 0), t('c', 100, 0), t('c', 100, 40), t('d', 9, 9)];
    const newer = [t('a', 0, 0), t('B', 50, 0), t('c', 100, 20), t('e', 300, 300)];
    const d = run(older, newer);
    const oldSeen = [...d.unchanged, ...d.moved, ...d.changed].map((p) => p[0]).concat(d.removed);
    const newSeen = [...d.unchanged, ...d.moved, ...d.changed].map((p) => p[1]).concat(d.added);
    expect([...oldSeen].sort()).toEqual([0, 1, 2, 3, 4]);
    expect([...newSeen].sort()).toEqual([0, 1, 2, 3]);
  });

  it('stays exact-per-component and flags it when a huge group has to be gated', () => {
    // 400 identical labels, all shifted by 3 pt: one big all-to-all group.
    const older: TextEntity[] = [];
    const newer: TextEntity[] = [];
    for (let i = 0; i < 400; i++) {
      const x = (i % 20) * 20;
      const y = Math.floor(i / 20) * 20;
      older.push(t('1820', x, y, 4));
      newer.push(t('1820', x + 3, y, 4));
    }
    const d = run(older, newer, { ...P, maxComponent: 50 });
    expect(d.gate).not.toBeNull();
    expect(d.moved).toHaveLength(400);
    expect(d.moved.every(([o, n]) => o === n)).toBe(true);
    expect([d.removed, d.added]).toEqual([[], []]);
  });

  describe('when the drawing was rescaled on the sheet', () => {
    // The drawing shrank to 90 % and moved; the old page is given both as
    // aligned to the new one and as it was.
    const old = [t('X1', 100, 100), t('910', 300, 200), t('FOOT', 500, 800, 9), t('NOTE', 100, 400, 9)];
    const inNew = aligned(old, 0.9, 30, 20);

    it('keeps a label that stayed where it was on the sheet', () => {
      const neu = [t('X1', 120, 110, 9), t('910', 300, 200, 9), t('FOOT', 500, 800, 9), t('NOTE', 120, 380, 8.1)];
      const d = diffText(inNew, neu, DIAGONAL, P, old);
      expect(d.unchanged).toHaveLength(4);
      expect(d.kept).toEqual([[2, 2]]);
      expect([d.moved, d.changed, d.removed, d.added]).toEqual([[], [], [], []]);
    });

    it('looks for a label in the drawing before it looks on the sheet', () => {
      // Two equal labels; the drawing's move puts one where the other was.
      const twins = [t('A', 100, 100), t('A', 120, 110, 9), t('X1', 300, 300), t('X2', 400, 300)];
      const neu = [t('A', 120, 110, 9), t('A', 138, 119, 8.1), t('X1', 300, 290, 9), t('X2', 390, 290, 9)];
      const d = diffText(aligned(twins, 0.9, 30, 20), neu, DIAGONAL, P, twins);
      expect(d.unchanged).toHaveLength(4);
      expect(d.kept).toEqual([]);
      expect(d.moved).toEqual([]);
    });

    it('reads a label that kept its size but went elsewhere as moved, not as changed', () => {
      const neu = [t('X1', 120, 110, 9), t('910', 300, 200, 9), t('FOOT', 480, 815, 9), t('NOTE', 120, 380, 8.1)];
      const d = diffText(inNew, neu, DIAGONAL, P, old);
      expect(d.moved).toEqual([[2, 2]]);
      expect([d.changed, d.removed, d.added]).toEqual([[], [], []]);
    });

    it('reads other content in a label\'s place on the sheet as a change', () => {
      // A header that stayed on the sheet and names another edition now.
      const head = [...old, t('2022 edition', 300, 50, 9)];
      const neu = [t('X1', 120, 110, 9), t('910', 300, 200, 9), t('FOOT', 500, 800, 9), t('NOTE', 120, 380, 8.1), t('2025 edition', 300, 50, 9)];
      const d = diffText(aligned(head, 0.9, 30, 20), neu, DIAGONAL, P, head);
      expect(d.changed).toEqual([[4, 4]]);
      expect([d.moved, d.removed, d.added]).toEqual([[], [], []]);
    });

    it('has nothing kept when the page is given only once', () => {
      const d = run(old, old.map((x) => ({ ...x })));
      expect(d.kept).toEqual([]);
    });
  });

  it('pairs the same content that moved and changed its size as one change', () => {
    // A page number set lower and a little larger.
    const d = run([t('8', 287, 775, 9.96), t('X1', 10, 10)], [t('8', 285, 789, 10.56), t('X1', 10, 10)]);
    expect(d.changed).toEqual([[0, 0]]);
    expect([d.moved, d.removed, d.added]).toEqual([[], [], []]);
  });

  describe('when a block of text moved as one', () => {
    // A legend: a name and a code per row. The first row was taken out and
    // the others moved up, each into the place of the one before.
    const rows = [['鋳鉄管', 'CI'], ['銅管', 'CU'], ['塩ビ管', 'VP'], ['ポリ管', 'PE'], ['コン管', 'HP']] as const;
    const legend = (from: number) =>
      rows.slice(from).flatMap(([name, code], k) => [t(name, 50, 100 + k * 20), t(code, 200, 100 + k * 20)]);

    it('reads rows that all moved up by one as moved, not as each replaced by the next', () => {
      const old = legend(0);
      const neu = legend(1);
      const d = run(old, neu);
      expect(names(old, d.removed)).toEqual(['鋳鉄管', 'CI']);
      expect(d.moved).toHaveLength(8);
      expect(d.moved.every(([i, j]) => old[i]!.text === neu[j]!.text)).toBe(true);
      expect([d.changed, d.added]).toEqual([[], []]);
    });

    it('reads rows pushed down by a new one as moved, and the new row as added', () => {
      const old = legend(1);
      const neu = legend(0);
      const d = run(old, neu);
      expect(names(neu, d.added)).toEqual(['鋳鉄管', 'CI']);
      expect(d.moved).toHaveLength(8);
      expect([d.changed, d.removed]).toEqual([[], []]);
    });

    // The same note of two lines at three places; each was moved a little, not all the same way.
    it('takes each of several blocks that say the same for the one nearest to it', () => {
      const note = (x: number, y: number) => [t('火打5.0本以上必要', x, y, 6.5), t('火打が取り付く梁せい105以上', x, y + 6.5, 6.5)];
      const places = [[866, 427, 881, 471], [949, 283, 984, 213], [953, 119, 983, 118]] as const;
      const old = places.flatMap(([x, y]) => note(x, y));
      for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
        const neu = order.flatMap((n) => note(places[n]![2], places[n]![3]));
        const d = run(old, neu);
        expect(d.moved.map(([i, j]) => [i >> 1, order[j >> 1]]).every(([from, to]) => from === to)).toBe(true);
        expect(d.moved).toHaveLength(6);
      }
    });

    it('still reads a single label replaced in place as a change', () => {
      // One label is not a block: the visible reading stands.
      const d = run([t('910', 50, 50), t('X1', 10, 10)], [t('1820', 50, 50), t('910', 300, 300), t('X1', 10, 10)]);
      expect(d.changed).toEqual([[0, 0]]);
      expect(d.added).toEqual([1]);
    });

    it('keeps a change inside a block that moved', () => {
      const old = legend(1);
      const neu = legend(1).map((x) => t(x.text === 'VP' ? 'VU' : x.text, x.x + 40, x.y + 30));
      const d = run(old, neu);
      expect(d.moved).toHaveLength(7);
      // In its place within the block, even though the block is elsewhere now.
      expect(d.changed.map(([i, j]) => [old[i]!.text, neu[j]!.text])).toEqual([['VP', 'VU']]);
      expect([d.removed, d.added]).toEqual([[], []]);
    });
  });

  it('is not gated in the ordinary case', () => {
    expect(run([t('a', 0, 0)], [t('a', 5, 5)]).gate).toBeNull();
  });
});
