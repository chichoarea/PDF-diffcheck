import type { Point, Size } from '../core/geometry';
import type { Room, RoomFor } from '../core/room';

/** Between a label and the text it stands by, or the frame round that, in pixels. */
const GAP = 3;

/**
 * Where on screen the old value can stand by the new one without covering
 * anything: its upper left corner, in pixels from the corner of the page at
 * this scale. First to the left of the new value, as it was there before it;
 * then to its right, over it, and under it. None where there is no room: the
 * bar under the page says what it was. `frame` is how far from the text its
 * frame is drawn (points).
 */
export function labelSpots({ box, free }: Room, scale: number, label: Size, frame: number): Point[] {
  const gap = frame * scale + GAP;
  const roomFor = (height: number): RoomFor | undefined => free.find((one) => one.height * scale >= height);
  const [beside, over] = [roomFor(label.height), roomFor(label.height + gap)];
  const [left, right] = [box.x * scale, (box.x + box.width) * scale];
  const [top, bottom] = [box.y * scale, (box.y + box.height) * scale];
  const middle = (top + bottom - label.height) / 2;
  const across = label.width + gap;
  const spots: Point[] = [];
  if (beside && beside.left * scale >= across) spots.push({ x: left - across, y: middle });
  if (beside && beside.right * scale >= across) spots.push({ x: right + gap, y: middle });
  if (over && over.above * scale >= label.width) spots.push({ x: left, y: top - gap - label.height });
  if (over && over.below * scale >= label.width) spots.push({ x: left, y: bottom + gap });
  return spots;
}
