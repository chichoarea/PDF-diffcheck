import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS, askAbout, type Subject } from './prompt';

const subject = (over: Partial<Subject> = {}): Subject => ({
  no: 3,
  kind: 'added',
  said: '線分 6本 追加',
  place: 'X2/Y1',
  sheet: 'A-03 1階平面図',
  oldValue: null,
  newValue: null,
  context: null,
  picture: 'QUJD',
  ...over,
});

describe('askAbout', () => {
  it('says of each change what the tool found, then shows it', () => {
    const parts = askAbout([subject(), subject({ no: 4, said: '910 → 1820', oldValue: '910', newValue: '1820', kind: 'changed' })], '日本語');
    expect(parts.filter((part) => 'png' in part)).toHaveLength(2);
    const [first, picture, second] = parts as [{ text: string }, { png: string }, { text: string }];
    expect(picture.png).toBe('QUJD');
    expect(first.text).toContain('Change 3');
    expect(first.text).toContain('線分 6本 追加');
    expect(first.text).toContain('X2/Y1');
    expect(first.text).toContain('A-03 1階平面図');
    expect(second.text).toContain('Change 4');
    expect(second.text).toContain('"910"');
    expect(second.text).toContain('"1820"');
  });

  it('leaves out what is not known', () => {
    const [first] = askAbout([subject({ place: '', sheet: '' })], '日本語') as [{ text: string }];
    expect(first.text).not.toMatch(/place|sheet|text:|sentence/i);
  });

  it('sends no picture of text, and cuts a very long one short', () => {
    const parts = askAbout([subject({ picture: null, newValue: 'あ'.repeat(5000) })], '日本語') as { text: string }[];
    expect(parts.every((part) => 'text' in part)).toBe(true);
    expect(parts[0]!.text.length).toBeLessThan(2000);
  });

  it('ends with which changes are asked for, and in which language where the drawing has none', () => {
    const parts = askAbout([subject(), subject({ no: 9 })], '日本語') as { text: string }[];
    expect(parts.at(-1)!.text).toContain('3, 9');
    expect(parts.at(-1)!.text).toContain('日本語');
  });
});

describe('INSTRUCTIONS', () => {
  it('names the fields the answer is read by', () => {
    for (const field of ['changes', 'no', 'what', 'before', 'after', 'sure']) expect(INSTRUCTIONS).toContain(`"${field}"`);
  });
});
