import { describe, expect, it } from 'vitest';
import type { StrokeChange } from './diffStrokes';
import { DEFAULT_PARAMS } from './params';
import type { StrokeEntity } from './strokes';
import { underlines, withoutUnderlines } from './underline';

const params = DEFAULT_PARAMS;

/** A piece of text 10 points high, its box from (x, y). */
const text = (x: number, y: number, width: number, size = 10) => ({ bbox: { x, y, width, height: size }, size });

describe('underlines', () => {
  const under = (from: number, to: number, at: number, ...texts: ReturnType<typeof text>[]) => underlines({ at, from, to }, texts, [], params.tables);

  it('takes a level line along the bottom of a text, about as wide as it, for one under it', () => {
    const figure = text(100, 50, 30);
    expect(under(100, 130, 60, figure)).toBe(true);
    // A little above or below, wider by less than a letter, or under a part of it.
    expect(under(95, 137, 58, figure)).toBe(true);
    expect(under(110, 125, 62.5, figure)).toBe(true);
    // Through it, or further down; much wider, or beside it.
    expect(under(100, 130, 55, figure)).toBe(false);
    expect(under(100, 130, 64, figure)).toBe(false);
    expect(under(100, 145, 60, figure)).toBe(false);
    expect(under(128, 139, 60, figure)).toBe(false);
  });

  it('takes one under several pieces of text for one, but not where most of it is under none', () => {
    expect(under(100, 145, 60, text(100, 50, 10), text(115, 50, 30))).toBe(true);
    expect(under(100, 200, 60, text(100, 50, 10), text(180, 50, 20))).toBe(false);
  });

  it('takes none that goes from one upright line to another, or past one: the rule of a cell, a dimension', () => {
    const figure = text(100, 50, 30);
    const under = (...upright: number[]) =>
      underlines({ at: 60, from: 97, to: 133 }, [figure], upright.map((at) => ({ at, from: 40, to: 80 })), params.tables);
    expect(under(97, 133)).toBe(false);
    expect(under(110)).toBe(false);
    expect(under(97)).toBe(true);
    expect(under(90, 140)).toBe(true);
    // They end above it.
    expect(underlines({ at: 60, from: 97, to: 133 }, [figure], [97, 133].map((at) => ({ at, from: 20, to: 50 })), params.tables)).toBe(true);
  });
});

describe('withoutUnderlines', () => {
  const line = (x0: number, x1: number, y: number) => [x0, y, x1, y];
  const change = (kind: StrokeChange['kind'], was: number[] | null, now: number[] | null): StrokeChange => ({ kind, was, now, width: 0.5 });
  const none = { old: [], new: [], moved: [] };
  const without = (changes: StrokeChange[], told: Partial<Parameters<typeof withoutUnderlines>[1]>, strokes: StrokeEntity[] = []) =>
    withoutUnderlines(changes, { ...none, ...told }, { old: strokes, new: strokes }, params);

  it('lets go of a line put in under a text that is another now, or new', () => {
    const lines = [change('added', null, line(100, 130, 60)), change('added', null, line(300, 330, 60))];
    expect(without(lines, { new: [text(100, 50, 30)] })).toEqual([lines[1]]);
  });

  it('takes the ends of one that is drawn as a thin box along with it', () => {
    // Wider than the text by a letter: its ends are under nothing.
    const box = [line(96, 134, 60), line(96, 134, 60.7), [96, 60, 96, 60.7], [134, 60, 134, 60.7]].map((pts) => change('added', null, pts));
    const beside = [change('added', null, [300, 60, 300, 60.7]), change('added', null, [96, 50, 96, 60.7])];
    expect(without([...box, ...beside], { new: [text(100, 50, 30)] })).toEqual(beside);
  });

  it('…and of one taken out with the text it was under', () => {
    const lines = [change('removed', line(100, 130, 60), null), change('removed', line(300, 330, 60), null)];
    expect(without(lines, { old: [text(100, 50, 30)] })).toEqual([lines[1]]);
    // A dimension, its line between two others: a line of the drawing.
    const ends = [100, 130].map((x): StrokeEntity => ({ kind: 'line', pts: [x, 40, x, 70], width: 0.5, color: '#000000' }));
    expect(without(lines, { old: [text(100, 50, 30)] }, ends)).toEqual(lines);
    // The new text has nothing to do with a line that is gone.
    expect(without(lines, { new: [text(100, 50, 30)] })).toEqual(lines);
  });

  it('takes a line that is under another text now apart', () => {
    const moved = change('moved', line(100, 130, 60), line(300, 330, 60));
    const [was, now] = [text(100, 50, 30), text(300, 50, 30)];
    expect(without([moved], { old: [was], new: [now] })).toEqual([]);
    // Under a text that is there still, it is gone: that is a change of its own.
    expect(without([moved], { new: [now] })).toEqual([change('removed', line(100, 130, 60), null)]);
    expect(without([moved], { old: [was] })).toEqual([change('added', null, line(300, 330, 60))]);
    expect(without([moved], {})).toEqual([moved]);
  });

  it('lets go of a line that moved with its text', () => {
    const moved = change('moved', line(100, 130, 60), line(300, 330, 60));
    expect(without([moved], { moved: [[text(100, 50, 30), text(300, 50, 30)]] })).toEqual([]);
    expect(without([moved], { moved: [[text(100, 50, 30), text(500, 50, 30)]] })).toEqual([moved]);
    // One put in under a text that only moved is news.
    const added = change('added', null, line(300, 330, 60));
    expect(without([added], { moved: [[text(100, 50, 30), text(300, 50, 30)]] })).toEqual([added]);
  });

  it('leaves what is no level line, and one that is only drawn otherwise', () => {
    const others = [
      change('added', null, [100, 60, 130, 63]),
      change('added', null, [100, 60, 110, 62, 120, 62, 130, 60]),
      change('changed', line(100, 130, 60), line(100, 130, 60)),
    ];
    expect(without(others, { old: [text(100, 50, 30)], new: [text(100, 50, 30)] })).toEqual(others);
  });
});
