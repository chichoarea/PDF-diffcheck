import { describe, expect, it } from 'vitest';
import type { SavedRecord } from '../core/resume';
import { inRecordOrder, isRecordFile } from './resume';

const record: SavedRecord = {
  mode: 'fixed',
  files: { old: { name: '図面_r4.pdf', sha256: 'aa' }, new: { name: '図面_r7.pdf', sha256: 'bb' } },
  items: [],
};
const named = (...names: string[]) => names.map((name) => ({ name }));

describe('isRecordFile', () => {
  it('takes a file for a record by its type or its name', () => {
    expect(isRecordFile(new File(['{}'], 'x.bin', { type: 'application/json' }))).toBe(true);
    expect(isRecordFile(new File(['{}'], '差分_図面_a_b.JSON'))).toBe(true);
    expect(isRecordFile(new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }))).toBe(false);
  });
});

describe('inRecordOrder', () => {
  it('puts two PDFs in the order of the record, where their names say which is which', () => {
    expect(inRecordOrder(named('図面_r7.pdf', '図面_r4.pdf'), record)).toEqual(named('図面_r4.pdf', '図面_r7.pdf'));
    expect(inRecordOrder(named('図面_r4.pdf', '図面_r7.pdf'), record)).toEqual(named('図面_r4.pdf', '図面_r7.pdf'));
  });

  it('says nothing where they do not', () => {
    expect(inRecordOrder(named('a.pdf', '図面_r4.pdf'), record)).toBeNull();
    expect(inRecordOrder(named('図面_r4.pdf'), record)).toBeNull();
    const same = { ...record, files: { old: record.files.old, new: { ...record.files.new, name: '図面_r4.pdf' } } };
    expect(inRecordOrder(named('図面_r4.pdf', '図面_r4.pdf'), same)).toBeNull();
  });
});
