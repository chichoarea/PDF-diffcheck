import type { ReviewStatus } from '../core/report';

/**
 * What a list row shows of an item's review, where a word would take the
 * room of the item's own text: the same in every language. The filter by
 * state has them before its words, and says so what they stand for; so
 * does the tooltip of each. (Not on the verdict buttons under the drawing:
 * in English the three would not fit there with them.) ⊘ is for a false
 * alarm: nothing there. ! is for what needs something done. It was ✕, which
 * closes and deletes things everywhere else, and readers thought of that.
 */
export const STATUS_MARK: Record<ReviewStatus, string> = { unreviewed: '', approved: '✓', rejected: '!', dismissed: '⊘' };

/** The item has a note. */
export const NOTE_MARK = '✎';

/** A word with its mark before it, where it has one. */
export const marked = (mark: string, word: string) => (mark === '' ? word : `${mark} ${word}`);
