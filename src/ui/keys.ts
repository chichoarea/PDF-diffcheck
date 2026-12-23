/**
 * The key goes to an input method (Japanese, Chinese) that is putting a word
 * together: Enter there picks the word, Escape drops it, and neither is a
 * command. Safari sends the Enter that picks the word with `isComposing`
 * already false, but as key 229, as every key an input method takes.
 */
export function isComposing(event: { nativeEvent: Pick<KeyboardEvent, 'isComposing' | 'keyCode'> }): boolean {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

/**
 * For a button that something else comes up in place of: the second click of
 * a double click would fall on that, which was not looked at yet.
 */
export const isSecondClick = (event: { detail: number }): boolean => event.detail > 1;

/** The keys held down while something is clicked. */
export interface Held {
  /** Shift: everything from the last one to this. */
  shift: boolean;
  /** ⌘ or Ctrl: this one more, or no longer. */
  command: boolean;
}

export const NOT_HELD: Held = { shift: false, command: false };

export const heldIn = (event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): Held => ({
  shift: event.shiftKey,
  command: event.metaKey || event.ctrlKey,
});
