import { describe, expect, it } from 'vitest';
import { tellApart } from './fileNames';

describe('tellApart', () => {
  it('divides two names where they begin to differ, a little before it', () => {
    expect(tellApart('公共建築工事標準仕様書（建築工事編）令和4年版.pdf', '公共建築工事標準仕様書（建築工事編）令和7年版.pdf')).toEqual([
      ['公共建築工事標準仕様書（建築工事', '編）令和4年版.pdf'],
      ['公共建築工事標準仕様書（建築工事', '編）令和7年版.pdf'],
    ]);
  });

  it('begins that part with the word the names differ in, where it begins close enough before', () => {
    // Where there is little room, 「old.pdf」 and 「new.pdf」 still fit: 「dense-old.pdf」 does not.
    expect(tellApart('slides-dense-old.pdf', 'slides-dense-new.pdf')).toEqual([
      ['slides-dense-', 'old.pdf'],
      ['slides-dense-', 'new.pdf'],
    ]);
  });

  it('does not cut a number or a word in two', () => {
    expect(tellApart('spec-rev12.pdf', 'spec-rev13.pdf')).toEqual([
      ['spec-', 'rev12.pdf'],
      ['spec-', 'rev13.pdf'],
    ]);
    expect(tellApart('plan12.pdf', 'plan13.pdf')).toEqual([
      ['', 'plan12.pdf'],
      ['', 'plan13.pdf'],
    ]);
  });

  it('has nothing before the part that differs where the names differ from the start', () => {
    expect(tellApart('old-plan.pdf', 'new-plan.pdf')).toEqual([
      ['', 'old-plan.pdf'],
      ['', 'new-plan.pdf'],
    ]);
  });

  it('keeps a name whole that is the same as the other: there is nothing to tell apart', () => {
    expect(tellApart('plan.pdf', 'plan.pdf')).toEqual([
      ['plan.pdf', ''],
      ['plan.pdf', ''],
    ]);
  });

  it('divides where the shorter name ends if the other only goes on', () => {
    expect(tellApart('契約書.pdf', '契約書_改.pdf')).toEqual([
      ['', '契約書.pdf'],
      ['', '契約書_改.pdf'],
    ]);
  });
});
