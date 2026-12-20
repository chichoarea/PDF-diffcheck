import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { FlowRun } from './runs';
import { buildStream, shownText, spansOf } from './stream';

const params = DEFAULT_PARAMS.flow.stream;

/** A run of 10 pt text; every character 5 pt wide (10 pt if Japanese). Lines 14 pt apart. */
const run = (text: string, x: number, line: number, over: Partial<FlowRun> = {}): FlowRun => {
  const width = [...text].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0);
  return {
    page: 0,
    text,
    spaceBefore: false,
    spaceAfter: false,
    bbox: { x, y: 100 + line * 14 - 8, width, height: 10 },
    angle: 0,
    size: 10,
    ...over,
  };
};
const spaces = (x: number, line: number): FlowRun => ({ ...run('', x, line), spaceAfter: true });
const textOf = (...pages: FlowRun[][]) => buildStream(pages, params).text;

describe('buildStream', () => {
  it('reads the runs in the order they come, with a space where there is a gap', () => {
    expect(textOf([run('The', 50, 0), run('quick', 70, 0), run('fox', 100, 0)])).toBe('The quick fox');
  });

  it('puts no space between runs that touch', () => {
    expect(textOf([run('quic', 50, 0), run('kly', 70, 0)])).toBe('quickly');
  });

  it('takes a run of spaces, or a space at the end of a run, as a space', () => {
    expect(textOf([run('one', 50, 0), spaces(65, 0), run('two', 66, 0)])).toBe('one two');
    expect(textOf([run('one', 50, 0, { spaceAfter: true }), run('two', 65.5, 0)])).toBe('one two');
  });

  it('reads on over the end of a line: a line break is a space', () => {
    expect(textOf([run('the end of a', 50, 0), run('line', 50, 1)])).toBe('the end of a line');
  });

  it('and over the end of a page', () => {
    expect(textOf([run('the end of a', 50, 0)], [run('page', 50, 0, { page: 1 })])).toBe('the end of a page');
  });

  it('remembers where each line begins, but not where a run goes on along its line', () => {
    const stream = buildStream(
      [
        [run('the end', 50, 0), run('of a', 90, 0), run('line', 50, 1)],
        [run('page', 50, 0, { page: 1 })],
      ],
      params,
    );
    expect(stream.text).toBe('the end of a line page');
    expect(stream.lineStarts).toEqual([13, 18]);
    // In Japanese, where no space is put in.
    expect(buildStream([[run('250,247', 300, 0), run('非支配持分', 50, 1)]], params).lineStarts).toEqual([7]);
  });

  it('puts no space into Japanese text, at a line break or anywhere', () => {
    expect(textOf([run('契約締結の日か', 50, 0), run('ら30日以内', 50, 1)])).toBe('契約締結の日から30日以内');
    expect(textOf([run('保', 50, 0), spaces(60, 0), run('護', 70, 0), spaces(80, 0), run('継電器', 90, 0)])).toBe(
      '保護継電器',
    );
    expect(textOf([run('表', 50, 0), spaces(60, 0), run('2.1.4', 64, 0), spaces(90, 0), run('とする', 94, 0)])).toBe(
      '表2.1.4とする',
    );
  });

  it('joins a word that was hyphenated at the end of a line, and remembers where', () => {
    const stream = buildStream([[run('an exam-', 50, 0), run('ple of it', 50, 1)]], params);
    expect(stream.text).toBe('an example of it');
    expect(stream.joins).toEqual([7]);
  });

  it('keeps a hyphen that the next line does not continue in lower case', () => {
    expect(textOf([run('the X-', 50, 0), run('Ray', 50, 1)])).toBe('the X-Ray');
    expect(textOf([run('pages 10 -', 50, 0), run('12', 50, 1)])).toBe('pages 10 - 12');
  });

  describe('hard breaks: where a line ends although more would have fitted', () => {
    // The lines of this page are 200 pt wide, from 50 to 250.
    const full = (text: string, line: number) => run(text.padEnd(40, 'x'), 50, line);
    const breaksOf = (...runs: FlowRun[]) => {
      const stream = buildStream([runs], params);
      return stream.breaks.map((at) => stream.text.slice(at, at + 6));
    };

    it('finds none in a paragraph that wraps', () => {
      expect(breaksOf(full('one', 0), full('two', 1), run('three.', 50, 2))).toEqual([]);
    });

    it('finds one after a short line', () => {
      expect(breaksOf(full('one', 0), run('ends.', 50, 1), full('Next paragraph', 2))).toEqual(['Next p']);
    });

    it('finds none where only the next word was too long for the line', () => {
      // 30 characters: 150 pt, to 200. "extraordinarily" (75 pt) would not fit.
      expect(breaksOf(run('a'.repeat(30), 50, 0), full('extraordinarily long', 1))).toEqual([]);
    });

    it('finds one where the lines are further apart than within a paragraph', () => {
      expect(breaksOf(full('one', 0), full('two', 3))).toEqual(['twoxxx']);
    });

    it('finds one where the size changes', () => {
      expect(breaksOf(full('Heading', 0), run('x'.repeat(50), 50, 1, { size: 8 }))).toEqual(['xxxxxx']);
    });

    it('finds one between the cells of a table: a wide gap on one line', () => {
      expect(breaksOf(full('one', 0), run('Name', 50, 1), run('Value', 150, 1))).toEqual(['Value']);
    });

    it('goes by the lines around it, not by the widest line of the page', () => {
      // A narrow block (to 150) under a title that is wider than it.
      const narrow = (text: string, line: number) => run(text.padEnd(20, 'x'), 50, line);
      expect(breaksOf(run('A title that is much wider than the block'.padEnd(60, '.'), 50, 0), narrow('one', 3), narrow('two', 4), narrow('three', 5), run('end.', 50, 6))).toEqual([
        'onexxx',
      ]);
    });

    it('finds one after a row of a table, where the next line begins left of its last cell', () => {
      // 「法人税等合計 | 252,662 | 250,247」, and the name of the next row below.
      const table = buildStream(
        [[run('法人税等合計', 50, 0), run('252,662', 250, 0), run('250,247', 350, 0), run('非支配持分損益', 50, 1)]],
        params,
      );
      const at = (text: string) => table.text.indexOf(text);
      expect(table.breaks).toEqual([at('252,662'), at('250,247'), at('非支配持分損益')]);
      // A cell whose text goes on to the next line, below where the cell began, is one cell.
      const cell = buildStream([[run('項目', 50, 0), run('長い説明が', 150, 0), run('続く', 150, 1)]], params);
      expect(cell.breaks).toEqual([cell.text.indexOf('長い説明が')]);
    });

    it('finds one where the text goes back up the page: the next cell, the next column', () => {
      // A cell of two lines, then the cell to its right.
      expect(breaksOf(run('wraps in', 50, 3), run('its cell', 50, 4), run('next cell', 150, 3))).toEqual(['next c']);
    });

    it('finds one before a line that starts like a list item', () => {
      expect(breaksOf(full('(1) first item that fills its line', 0), full('(2) second item', 1))).toEqual(['(2) se']);
      expect(breaksOf(run('(ア)床置形は固定する', 50, 0), run('(イ)天井吊形は吊る', 50, 1))).toEqual(['(イ)天井吊']);
      expect(breaksOf(run('10節軽量コンクリート', 50, 0), run('11節寒中コンクリート', 50, 1))).toEqual(['11節寒中コ']);
      expect(breaksOf(full('some text and then', 0), full('1.5 times as much', 1))).toEqual([]);
    });

    it('takes a raised figure as part of its line', () => {
      const raised: FlowRun = { ...run('3', 90, 0), size: 6, bbox: { x: 90, y: 90, width: 3, height: 6 } };
      const stream = buildStream([[run('200 kg/m', 50, 0), raised, run('or less', 96, 0), run('next line', 50, 1)]], params);
      expect(stream.text).toBe('200 kg/m3 or less next line');
      expect(stream.breaks).toEqual([]);
    });

    it('does not let a break change the text itself', () => {
      const cell = buildStream([[full('一', 0), run('運転及', 50, 1), run('び停止', 50, 2)]], params);
      expect(cell.text.endsWith('運転及び停止')).toBe(true);
    });
  });
});

describe('shownText', () => {
  it('parts what the layout parts, where the text itself has no space', () => {
    // Three cells of a table, one below the other.
    const stream = buildStream([[run('施工箇所', 50, 0), run('セメントの種類', 150, 0), run('平均気温', 250, 0)]], params);
    expect(stream.text).toBe('施工箇所セメントの種類平均気温');
    expect(shownText(stream, 0, stream.text.length)).toBe('施工箇所 セメントの種類 平均気温');
    expect(shownText(stream, 4, 11)).toBe('セメントの種類');
  });

  it('adds nothing where there is a space already', () => {
    const stream = buildStream([[run('Name', 50, 0), run('Value', 150, 0)]], params);
    expect(shownText(stream, 0, stream.text.length)).toBe('Name Value');
  });
});

describe('spansOf', () => {
  it('gives the box of a part of a run', () => {
    const stream = buildStream([[run('The quick fox', 50, 0)]], params);
    const [span] = spansOf(stream, 4, 9);
    expect(span!.page).toBe(0);
    // "The " is 3 × 0.55 + 0.3 of 6.65 widths in all; the box is 65 pt wide.
    expect(span!.box.x).toBeCloseTo(50 + (65 * 1.95) / 6.65, 3);
    expect(span!.box.width).toBeCloseTo((65 * 2.75) / 6.65, 3);
  });

  it('gives one box for each line a text runs over', () => {
    const stream = buildStream([[run('the end of a', 50, 0), run('line and more', 50, 1)]], params);
    const spans = spansOf(stream, 4, 17);
    expect(spans).toHaveLength(2);
    expect(spans[0]!.box.y).toBe(92);
    expect(spans[1]!.box.y).toBe(106);
    expect(spans[1]!.box.x).toBe(50);
  });

  it('joins the boxes of runs that follow one another on a line', () => {
    const stream = buildStream([[run('The', 50, 0), run('quick', 70, 0), run('fox', 100, 0)]], params);
    const spans = spansOf(stream, 0, stream.text.length);
    expect(spans).toEqual([{ page: 0, box: { x: 50, y: 92, width: 65, height: 10 } }]);
  });

  it('follows a text over a page break', () => {
    const stream = buildStream([[run('the end of a', 50, 0)], [run('page', 50, 0, { page: 1 })]], params);
    expect(spansOf(stream, 9, stream.text.length).map((span) => span.page)).toEqual([0, 1]);
  });
});
