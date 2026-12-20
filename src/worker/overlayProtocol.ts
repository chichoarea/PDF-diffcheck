import type { PixelBox } from '../core/overlay';
import type { PixelParams } from '../core/params';

// Messages between the page and the overlay worker.

/** Both bitmaps are transferred, and of the same pixel size. */
export type OverlayRequest =
  /** 重ね: both pages composed into one picture. */
  | { id: number; kind: 'compose'; older: ImageBitmap; newer: ImageBitmap; params: PixelParams }
  /** The crops of a 未説明 item: what differs within `within`, a see-through picture for each. */
  | { id: number; kind: 'masks'; older: ImageBitmap; newer: ImageBitmap; params: PixelParams; within: PixelBox };

export type OverlayResponse =
  | { id: number; bitmap: ImageBitmap }
  | { id: number; masks: { old: ImageBitmap; new: ImageBitmap } }
  | { id: number; error: string };
