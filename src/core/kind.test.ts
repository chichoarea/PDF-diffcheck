import { describe, expect, it } from 'vitest';
import { lookOf, pageKind, pagesToLookAt, recognize, type FileLook } from './kind';
import type { TextEntity } from './normalize';
import { DEFAULT_PARAMS } from './params';

const params = DEFAULT_PARAMS.kind;

/** A text on a level line: its foot at `y`, each letter 5 pt wide. */
const text = (value: string, x: number, y: number, angle = 0): TextEntity => ({
  text: value,
  x,
  y,
  bbox: { x, y: y - 10, width: value.length * 5, height: 10 },
  angle,
  size: 10,
});

/** A line of running text: 49 letters of the alphabet and 11 spaces, which is 24.5 letters. */
const LINE = 'the supplier shall deliver the goods to the buyer on the day'.padEnd(60, '.');
const lines = (count: number, value = LINE) => Array.from({ length: count }, (_, n) => text(value, 72, 100 + n * 14));
/** Labels: short texts all over the sheet. */
const labels = (count: number) => Array.from({ length: count }, (_, n) => text(`VAV-${n}`, 40 + (n % 12) * 90, 400 + Math.floor(n / 12) * 30));

describe('lookOf', () => {
  it('counts the letters and the share of them in long lines', () => {
    const look = lookOf([...lines(10), text('Page 3', 280, 800)], 4, 0, params);
    // "Page 3" is 2.5: the space is none
    expect(look.letters).toBeCloseTo(247.5);
    expect(look.long).toBeCloseTo(245 / 247.5);
    expect(look).toMatchObject({ strokes: 4, pictures: 0 });
  });

  it('takes an ideograph, a kana or a syllable of Hangul for one letter and anything else for half', () => {
    expect(lookOf([text('受注者は、設計図書に従い工事を施工しなければならない。', 72, 100)], 0, 0, params).letters).toBe(27);
    expect(lookOf([text('ABCD 12', 72, 100)], 0, 0, params).letters).toBe(3);
    // a syllable of Hangul is as wide as an ideograph: a line of Korean prose holds some thirty of them
    expect(lookOf([text('대통령의 계엄 선포권은 전시 사변 또는 이에 준하는 국가비상사태에', 72, 100)], 0, 0, params).letters).toBe(28);
  });

  it('reads the pieces of one line as one line', () => {
    // A line set in three pieces, as office software writes it.
    const pieces = [text(LINE.slice(0, 20), 72, 100), text(LINE.slice(20, 40), 172, 100), text(LINE.slice(40), 272, 100)];
    expect(lookOf(pieces, 0, 0, params).long).toBe(1);
  });

  it('does not join what stands far apart on one line: the cells of a table, labels', () => {
    const row = [text('Pump P-1', 40, 100), text('2.2 kW', 300, 100), text('1 set', 500, 100), text('see note 4', 700, 100)];
    expect(lookOf(row, 0, 0, params).long).toBe(0);
  });

  it('counts turned text as letters, never as a long line', () => {
    const look = lookOf([text(LINE, 72, 100, 90)], 0, 0, params);
    expect(look.letters).toBe(24.5);
    expect(look.long).toBe(0);
  });

  it('is 0 of an empty page', () => {
    expect(lookOf([], 0, 0, params)).toEqual({ letters: 0, long: 0, strokes: 0, pictures: 0 });
  });
});

describe('pageKind', () => {
  it('is prose where most of the writing is long lines and little is drawn', () => {
    expect(pageKind(lookOf(lines(30), 12, 0, params), params)).toBe('prose');
  });

  it('is prose with a table or a figure on the page, as long as long lines carry a fifth of it', () => {
    const page = [...lines(8), ...labels(60)];
    expect(lookOf(page, 40, 0, params).long).toBeGreaterThan(0.2);
    expect(pageKind(lookOf(page, 40, 0, params), params)).toBe('prose');
  });

  it('is laid out where the texts are labels: a drawing, a slide, a form', () => {
    expect(pageKind(lookOf(labels(80), 400, 0, params), params)).toBe('laid');
    expect(pageKind(lookOf(labels(80), 0, 0, params), params)).toBe('laid');
  });

  it('is laid out where much is drawn, whatever the text: a sheet of notes in a frame with its tables', () => {
    expect(pageKind(lookOf(lines(40), 151, 0, params), params)).toBe('laid');
    expect(pageKind(lookOf(lines(40), 150, 0, params), params)).toBe('prose');
  });

  it('is laid out where pictures take a good part of the page, whatever the text: a manual of screenshots, a slide, a scan', () => {
    expect(pageKind(lookOf(lines(30), 12, 0.16, params), params)).toBe('laid');
    expect(pageKind(lookOf(lines(30), 12, 1, params), params)).toBe('laid');
    // a logo, a small figure
    expect(pageKind(lookOf(lines(30), 12, 0.15, params), params)).toBe('prose');
  });

  it('is laid out where the page is a picture or a drawing without text', () => {
    expect(pageKind(lookOf([], 0, 0.9, params), params)).toBe('laid');
    expect(pageKind(lookOf([], 300, 0, params), params)).toBe('laid');
  });

  it('is thin where next to nothing is on it: a cover, the page of the signatures, a blank', () => {
    expect(pageKind(lookOf([], 0, 0, params), params)).toBe('thin');
    expect(pageKind(lookOf([text('General Conditions', 200, 300), text('2026', 280, 340)], 2, 0, params), params)).toBe('thin');
    // …but a title over a picture is a slide
    expect(pageKind(lookOf([text('General Conditions', 200, 300)], 2, 0.6, params), params)).toBe('laid');
  });
});

describe('pagesToLookAt', () => {
  it('is every page of a file that has no more than asked for', () => {
    expect(pagesToLookAt(0, 20)).toEqual([]);
    expect(pagesToLookAt(1, 20)).toEqual([0]);
    expect(pagesToLookAt(20, 20)).toEqual(Array.from({ length: 20 }, (_, n) => n));
  });

  it('is the first, the last and those evenly between them of a longer one', () => {
    expect(pagesToLookAt(100, 4)).toEqual([0, 33, 66, 99]);
    const pages = pagesToLookAt(355, 20);
    expect(pages).toHaveLength(20);
    expect(pages[0]).toBe(0);
    expect(pages.at(-1)).toBe(354);
    expect(pages).toEqual([...new Set(pages)].sort((a, b) => a - b));
  });

  it('is the same pages each time', () => {
    expect(pagesToLookAt(296, 20)).toEqual(pagesToLookAt(296, 20));
  });
});

describe('recognize', () => {
  const file = (prose: number, laid: number): FileLook => ({ prose, laid });

  it('is flowing text where the pages of both files are prose', () => {
    expect(recognize([file(20, 0), file(18, 2)], params)).toEqual({ mode: 'flow', sure: true });
    // figures and tables on a page in five
    expect(recognize([file(16, 4), file(17, 3)], params)).toEqual({ mode: 'flow', sure: true });
  });

  it('is page by page where they are laid out', () => {
    expect(recognize([file(0, 20), file(0, 20)], params)).toEqual({ mode: 'fixed', sure: true });
    // a drawing set with its sheets of notes
    expect(recognize([file(3, 17), file(6, 14)], params)).toEqual({ mode: 'fixed', sure: true });
  });

  it('is page by page, and not sure, in between: flowing text would leave lines and pictures uncompared', () => {
    expect(recognize([file(10, 10), file(10, 10)], params)).toEqual({ mode: 'fixed', sure: false });
    expect(recognize([file(11, 9), file(11, 9)], params)).toEqual({ mode: 'fixed', sure: false });
    // a notice with its slides after it, a newsletter set in boxes: most pages have long lines, and pictures that matter
    expect(recognize([file(14, 4), file(14, 4)], params)).toEqual({ mode: 'fixed', sure: false });
    expect(recognize([file(5, 3), file(5, 3)], params)).toEqual({ mode: 'fixed', sure: false });
    // one file reads as prose, the other does not
    expect(recognize([file(20, 0), file(0, 20)], params)).toEqual({ mode: 'fixed', sure: false });
    expect(recognize([file(20, 0), file(11, 9)], params)).toEqual({ mode: 'fixed', sure: false });
  });

  it('is not sure of a file of a page or two of prose: a flyer and a form with its small print look the same', () => {
    expect(recognize([file(1, 0), file(1, 0)], params)).toEqual({ mode: 'fixed', sure: false });
    expect(recognize([file(2, 0), file(2, 0)], params)).toEqual({ mode: 'fixed', sure: false });
    expect(recognize([file(3, 0), file(3, 0)], params)).toEqual({ mode: 'flow', sure: true });
    expect(recognize([file(3, 0), file(2, 0)], params)).toEqual({ mode: 'fixed', sure: false });
  });

  it('is page by page where there is nothing to go by: files without text are compared as they look', () => {
    expect(recognize([file(0, 0), file(0, 0)], params)).toEqual({ mode: 'fixed', sure: true });
    expect(recognize([file(0, 12), file(0, 0)], params)).toEqual({ mode: 'fixed', sure: true });
    // nothing to go by in one file, prose in the other
    expect(recognize([file(0, 0), file(20, 0)], params)).toEqual({ mode: 'fixed', sure: false });
  });

  it('says the same whichever file is the old one', () => {
    for (const [a, b] of [[file(20, 0), file(3, 9)], [file(17, 3), file(2, 0)], [file(0, 0), file(5, 1)]] as const) {
      expect(recognize([a, b], params)).toEqual(recognize([b, a], params));
    }
  });
});
