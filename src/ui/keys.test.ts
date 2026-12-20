import { describe, expect, it } from 'vitest';
import { isComposing } from './keys';

const key = (isComposing: boolean, keyCode: number) => ({ nativeEvent: { isComposing, keyCode } });

describe('isComposing', () => {
  it('takes a key pressed while an input method puts a word together as part of it', () => {
    expect(isComposing(key(true, 13))).toBe(true);
  });

  it('takes the Enter that picks the word as part of it too, as Safari sends it', () => {
    expect(isComposing(key(false, 229))).toBe(true);
  });

  it('leaves a key pressed outside of one alone', () => {
    expect(isComposing(key(false, 13))).toBe(false);
  });
});
