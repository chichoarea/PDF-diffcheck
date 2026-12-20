import { describe, expect, it } from 'vitest';
import { newerByName } from './fileOrder';

const newer = (a: string, b: string) => newerByName(a, b);

describe('newerByName', () => {
  it('reads the larger number where the names differ in one: a version, an edition, a date', () => {
    expect(newer('spec_r10.pdf', 'spec_r9.pdf')).toBe(true);
    expect(newer('spec_r9.pdf', 'spec_r10.pdf')).toBe(false);
    expect(newer('仕様書_第3版.pdf', '仕様書_第2版.pdf')).toBe(true);
    expect(newer('S-101_改4.pdf', 'S-101_改5.pdf')).toBe(false);
    expect(newer('report_20240501.pdf', 'report_20231201.pdf')).toBe(true);
    expect(newer('Directive_2011-83_consolidated_2014.pdf', 'Directive_2011-83_consolidated_2018.pdf')).toBe(false);
    expect(newer('longformer_v1.pdf', 'longformer_v2.pdf')).toBe(false);
  });

  it('reads a word that only one of the names has: new and old, this time and last time', () => {
    expect(newer('Supply_Agreement_new.pdf', 'Supply_Agreement_old.pdf')).toBe(true);
    expect(newer('old.pdf', 'new.pdf')).toBe(false);
    expect(newer('DUA_current.pdf', 'DUA_previous.pdf')).toBe(true);
    expect(newer('契約書(新).pdf', '契約書(旧).pdf')).toBe(true);
    expect(newer('S-102_基礎伏図_改訂後.pdf', 'S-102_基礎伏図_改訂前.pdf')).toBe(true);
    expect(newer('仕様書_今回.pdf', '仕様書_前回.pdf')).toBe(true);
    expect(newer('記入例_前回.pdf', '記入例_今回.pdf')).toBe(false);
    expect(newer('申告書_前年分.pdf', '申告書_本年分.pdf')).toBe(false);
    expect(newer('规范_修订后.pdf', '规范_修订前.pdf')).toBe(true);
    expect(newer('plan_draft.pdf', 'plan_final.pdf')).toBe(false);
  });

  it('reads a letter after a word for a revision', () => {
    expect(newer('plan rev A.pdf', 'plan rev B.pdf')).toBe(false);
    expect(newer('plan_RevC.pdf', 'plan_RevB.pdf')).toBe(true);
  });

  it('says nothing where the names do not say', () => {
    expect(newer('a.pdf', 'b.pdf')).toBeNull();
    expect(newer('same.pdf', 'same.pdf')).toBeNull();
    expect(newer('plan_A.pdf', 'plan_B.pdf')).toBeNull();
    expect(newer('仕様書_建築.pdf', '仕様書_機械.pdf')).toBeNull();
  });

  it('takes an English word whole: no "old" in "holder", no "new" in "renewal"', () => {
    expect(newer('holder_list.pdf', 'golden_list.pdf')).toBeNull();
    expect(newer('lease_renewal.pdf', 'lease_original.pdf')).toBeNull();
  });

  it('says nothing where the words say one thing and the numbers or other words another', () => {
    expect(newer('new_v1.pdf', 'old_v1.pdf')).toBe(true);
    expect(newer('new_draft.pdf', 'old_final.pdf')).toBeNull();
  });

  it('reads full-width forms and capitals alike', () => {
    expect(newer('仕様書_第１０版.pdf', '仕様書_第９版.pdf')).toBe(true);
    expect(newer('Agreement_NEW.pdf', 'Agreement_OLD.pdf')).toBe(true);
  });
});
