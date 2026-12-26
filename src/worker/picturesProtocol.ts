import type { Palette, PixelBox } from '../core/overlay';
import type { PixelParams } from '../core/params';

// Messages between the page and the worker that computes pictures.

/** All bitmaps are transferred; two in one request are of the same pixel size. */
export type PictureRequest =
  /** 重ね: both pages composed into one picture. */
  | { id: number; kind: 'compose'; older: ImageBitmap; newer: ImageBitmap; params: PixelParams; palette: Palette }
  /** The crops of a 未説明 item: what differs within `within`, a see-through picture for each. */
  | { id: number; kind: 'masks'; older: ImageBitmap; newer: ImageBitmap; params: PixelParams; palette: Palette; within: PixelBox }
  /** 単体, 並列: a page without its colours. */
  | { id: number; kind: 'grey'; page: ImageBitmap };

export type PictureResponse =
  | { id: number; bitmap: ImageBitmap }
  | { id: number; masks: { old: ImageBitmap; new: ImageBitmap } }
  /** Null: the page has no colours. */
  | { id: number; grey: ImageBitmap | null }
  | { id: number; error: string };
