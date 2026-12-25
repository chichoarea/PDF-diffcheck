import { describe, expect, it } from 'vitest';
import type { ChangeItem } from '../report';
import { readAnswer } from './answer';

type Said = Pick<ChangeItem, 'kind' | 'target' | 'oldValue' | 'newValue'> & Partial<ChangeItem>;
const lines: Said = { kind: 'added', target: 'stroke', oldValue: null, newValue: null };
const size: Said = { kind: 'changed', target: 'text', oldValue: '910', newValue: '1,820' };

const of = (...items: Said[]) => new Map(items.map((item, at) => [at + 1, item]));
const one = (over: object = {}) => ({ no: 1, what: '柱を追加', before: 'なし', after: '柱', sure: true, ...over });
const reply = (...changes: object[]) => JSON.stringify({ changes });

describe('readAnswer', () => {
  it('reads one text for each change', () => {
    const read = readAnswer(reply(one(), one({ no: 2, what: '窓を拡幅', sure: false })), of(lines, lines));
    expect(read.get(1)).toEqual({ what: '柱を追加', before: 'なし', after: '柱', by: 'ai' });
    expect(read.get(2)).toEqual({ what: '窓を拡幅', before: 'なし', after: '柱', by: 'unsure' });
  });

  it('reads it with something round it', () => {
    for (const text of [
      `\`\`\`json\n${reply(one())}\n\`\`\``,
      `Here you are {as asked}:\n${reply(one())}\nThat is all.`,
      JSON.stringify([one()]),
      `<think>{"changes": maybe}</think>${reply(one())}`,
      reply(one({ no: '1' })),
    ]) {
      expect(readAnswer(text, of(lines)).get(1)?.what, text).toBe('柱を追加');
    }
  });

  it('reads nothing where there is nothing to read', () => {
    for (const text of ['', 'I cannot.', '{"changes":', '{}', '{"changes":"x"}', '[1,2]', 'null']) {
      expect(readAnswer(text, of(lines)).size, text).toBe(0);
    }
  });

  it('takes no change it did not ask for, and none that says nothing', () => {
    const read = readAnswer(reply(one({ no: 7 }), one({ what: ' ', before: '', after: '' })), of(lines));
    expect(read.size).toBe(0);
  });

  it('is only sure where that is said', () => {
    for (const sure of [undefined, null, 'true', 1]) {
      expect(readAnswer(reply(one({ sure })), of(lines)).get(1)?.by).toBe('unsure');
    }
  });

  it('writes each on one line, and not without end', () => {
    const text = readAnswer(reply(one({ what: '柱を\n  追加 ', after: 'x'.repeat(900) })), of(lines)).get(1)!;
    expect(text.what).toBe('柱を 追加');
    expect(text.after.length).toBeLessThanOrEqual(301);
  });

  it('does not take its word where the values the tool read are not in it', () => {
    const by = (item: Said, over: object) => readAnswer(reply(one(over)), of(item)).get(1)?.by;
    expect(by(size, { before: '910', after: '1820' })).toBe('ai');
    expect(by(size, { before: '開口幅 910mm', after: '開口幅 1,820 mm' })).toBe('ai');
    // In the first of the three, it is said too.
    expect(by(size, { what: '寸法を 910 から 1820 に変更', before: '', after: '' })).toBe('ai');
    expect(by(size, { before: '910', after: '1280' })).toBe('unsure');
    expect(by(size, { before: '901', after: '1820' })).toBe('unsure');
    // 1820 is not in 18200, nor 910 in 1910.
    expect(by(size, { before: '910', after: '18200' })).toBe('unsure');
    expect(by(size, { before: '1910', after: '1820' })).toBe('unsure');
    // The wrong way round.
    expect(by(size, { before: '1820', after: '910' })).toBe('unsure');
    expect(by({ ...lines, target: 'text', newValue: 'P1' }, { before: 'なし', after: 'Ｐ１' })).toBe('ai');
    expect(by({ ...lines, kind: 'removed', target: 'text', oldValue: 'P1' }, { before: 'P2', after: 'なし' })).toBe('unsure');
  });

  it('asks for no value of a long text, or of one with several changes', () => {
    const by = (item: Said) => readAnswer(reply(one()), of(item)).get(1)?.by;
    expect(by({ ...size, oldValue: null, newValue: '長い文'.repeat(30) })).toBe('ai');
    expect(by({ ...size, parts: [{ oldValue: 'a', newValue: 'b' }, { oldValue: 'c', newValue: 'd' }] })).toBe('ai');
  });
});
