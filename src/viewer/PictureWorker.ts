import type { Palette, PixelBox } from '../core/overlay';
import type { PixelParams } from '../core/params';
import picturesWorker from '../worker/pictures.worker.ts?worker&url';
import type { PictureRequest, PictureResponse } from '../worker/picturesProtocol';
import { startWorker } from '../worker/spawn';

interface Waiting {
  resolve: (response: PictureResponse) => void;
  reject: (error: Error) => void;
}

/** Pictures that come back for nobody are let go. */
const closeAll = (response: PictureResponse) => {
  if ('bitmap' in response) response.bitmap.close();
  if ('masks' in response) {
    response.masks.old.close();
    response.masks.new.close();
  }
  if ('grey' in response) response.grey?.close();
};

/**
 * The page's end of the worker that computes pictures (pictures.worker.ts).
 * The worker starts with the first picture that is asked for.
 */
export class PictureWorker {
  readonly #params: PixelParams;
  #worker: Worker | null = null;
  #nextId = 1;
  readonly #waiting = new Map<number, Waiting>();
  #destroyed = false;

  constructor(params: PixelParams) {
    this.#params = params;
  }

  /** Takes over both bitmaps. They must be the same size. */
  async compose(older: ImageBitmap, newer: ImageBitmap, palette: Palette): Promise<ImageBitmap> {
    const response = await this.#ask(
      (id) => ({ id, kind: 'compose', older, newer, params: this.#params, palette }),
      [older, newer],
    );
    if (!('bitmap' in response)) throw new Error('The picture worker answered something else');
    return response.bitmap;
  }

  /**
   * The crops of a 未説明 item: what differs within `within` (pixels), red on
   * the old one and green on the new one (see differenceMasks). Takes over
   * both bitmaps, which must be the same size.
   */
  async masks(
    older: ImageBitmap,
    newer: ImageBitmap,
    palette: Palette,
    within: PixelBox,
  ): Promise<{ old: ImageBitmap; new: ImageBitmap }> {
    const response = await this.#ask(
      (id) => ({ id, kind: 'masks', older, newer, params: this.#params, palette, within }),
      [older, newer],
    );
    if (!('masks' in response)) throw new Error('The picture worker answered something else');
    return response.masks;
  }

  /** The page without its colours; null where it has none. Takes over the bitmap. */
  async grey(page: ImageBitmap): Promise<ImageBitmap | null> {
    const response = await this.#ask((id) => ({ id, kind: 'grey', page }), [page]);
    if (!('grey' in response)) throw new Error('The picture worker answered something else');
    return response.grey;
  }

  #ask(request: (id: number) => PictureRequest, bitmaps: ImageBitmap[]): Promise<PictureResponse> {
    if (this.#destroyed) {
      for (const bitmap of bitmaps) bitmap.close();
      return Promise.reject(new Error('The picture worker is closed'));
    }
    const worker = (this.#worker ??= this.#start());
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      worker.postMessage(request(id), bitmaps);
    });
  }

  destroy(): void {
    this.#destroyed = true;
    this.#worker?.terminate();
    this.#worker = null;
    this.#failAll(new Error('The picture worker is closed'));
  }

  #start(): Worker {
    const worker = startWorker(picturesWorker, import.meta.url);
    worker.onmessage = ({ data }: MessageEvent<PictureResponse>) => {
      const waiting = this.#waiting.get(data.id);
      if (!waiting) {
        closeAll(data);
        return;
      }
      this.#waiting.delete(data.id);
      if ('error' in data) waiting.reject(new Error(data.error));
      else waiting.resolve(data);
    };
    worker.onerror = (event) => this.#failAll(new Error(event.message || 'The picture worker failed'));
    return worker;
  }

  #failAll(error: Error): void {
    for (const waiting of this.#waiting.values()) waiting.reject(error);
    this.#waiting.clear();
  }
}
