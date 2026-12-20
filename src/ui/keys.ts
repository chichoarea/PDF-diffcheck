/**
 * The key goes to an input method (Japanese, Chinese) that is putting a word
 * together: Enter there picks the word, Escape drops it, and neither is a
 * command. Safari sends the Enter that picks the word with `isComposing`
 * already false, but as key 229, as every key an input method takes.
 */
export function isComposing(event: { nativeEvent: Pick<KeyboardEvent, 'isComposing' | 'keyCode'> }): boolean {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}
