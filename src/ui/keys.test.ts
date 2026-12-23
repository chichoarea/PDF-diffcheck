import { describe, expect, it } from 'vitest';
import { heldIn, isComposing, isSecondClick } from './keys';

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

describe('isSecondClick', () => {
  it('tells the second click of a double click, and any after it, from the first', () => {
    expect([1, 2, 3].map((detail) => isSecondClick({ detail }))).toEqual([false, true, true]);
  });

  it('takes a button pressed by key, which counts no clicks, as pressed', () => {
    expect(isSecondClick({ detail: 0 })).toBe(false);
  });
});

describe('heldIn', () => {
  const click = { shiftKey: false, metaKey: false, ctrlKey: false };

  it('takes ⌘ and Ctrl for the same', () => {
    expect(heldIn({ ...click, metaKey: true })).toEqual({ shift: false, command: true });
    expect(heldIn({ ...click, ctrlKey: true })).toEqual({ shift: false, command: true });
  });

  it('tells Shift from them', () => {
    expect(heldIn({ ...click, shiftKey: true })).toEqual({ shift: true, command: false });
    expect(heldIn(click)).toEqual({ shift: false, command: false });
  });
});
