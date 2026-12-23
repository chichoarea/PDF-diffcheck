import { describe, expect, it } from 'vitest';
import type { Room, RoomFor } from '../core/room';
import { labelSpots } from './labels';

describe('labelSpots', () => {
  /** A text 30 × 10 points at (100, 50), with so much room around it for a note 10 points high, and one of 20. */
  const room = (low: Partial<RoomFor>, high: Partial<RoomFor> = low): Room => {
    const none = { left: 0, right: 0, above: 0, below: 0 };
    return { box: { x: 100, y: 50, width: 30, height: 10 }, free: [{ height: 10, ...none, ...low }, { height: 20, ...none, ...high }] };
  };
  const label = { width: 40, height: 18 };

  it('stands to the left of the text where it has room, as it was before it; else to its right, over or under it', () => {
    // Twice as large on screen: the text is at (200, 100), 60 × 20 pixels.
    expect(labelSpots(room({ left: 30, right: 30, above: 30, below: 30 }), 2, label, 0)).toEqual([
      { x: 200 - 3 - 40, y: 101 },
      { x: 260 + 3, y: 101 },
      { x: 200, y: 100 - 3 - 18 },
      { x: 200, y: 120 + 3 },
    ]);
    expect(labelSpots(room({ right: 30 }), 2, label, 0)).toEqual([{ x: 263, y: 101 }]);
    expect(labelSpots(room({}), 2, label, 0)).toEqual([]);
  });

  it('stands outside the frame that is drawn round the text, and has room for that too', () => {
    expect(labelSpots(room({ left: 30, above: 30 }), 2, label, 2)).toEqual([
      { x: 200 - 4 - 3 - 40, y: 101 },
      { x: 200, y: 100 - 4 - 3 - 18 },
    ]);
    expect(labelSpots(room({ left: 22 }), 2, label, 0)).toHaveLength(1);
    expect(labelSpots(room({ left: 22 }), 2, label, 2)).toHaveLength(0);
  });

  it('asks for the room there is for a note as high as the label is at that zoom', () => {
    // As large as on paper the label is higher than the text: the room for a higher note counts.
    expect(labelSpots(room({ right: 100 }, { right: 20 }), 1, label, 0)).toEqual([]);
    expect(labelSpots(room({ right: 100 }, { right: 60 }), 1, label, 0)).toHaveLength(1);
    // Seen from so far off that it is higher than any of them: none.
    expect(labelSpots(room({ left: 300, right: 300, above: 300 }), 0.8, label, 0)).toEqual([]);
  });
});
