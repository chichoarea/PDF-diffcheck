/// <reference lib="webworker" />
import { composeOverlay, differenceMasks } from '../core/overlay';
import type { OverlayRequest, OverlayResponse } from './overlayProtocol';

// Composes the 重ね picture off the main thread: two rendered pages in, one
// red / blue / gray picture out. For the crops of a 未説明 item, two
// see-through pictures out instead: red on the old crop, blue on the new.

declare const self: DedicatedWorkerGlobalScope;

let canvas: OffscreenCanvas | null = null;

function pixelsOf(bitmap: ImageBitmap): Uint8ClampedArray {
  if (!canvas || canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  }
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.clearRect(0, 0, bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

self.onmessage = async ({ data }: MessageEvent<OverlayRequest>) => {
  const { id, older, newer, params } = data;
  let response: OverlayResponse;
  try {
    const { width, height } = newer;
    const oldPixels = pixelsOf(older);
    const newPixels = pixelsOf(newer);
    const picture = (pixels: Uint8ClampedArray<ArrayBuffer>) => createImageBitmap(new ImageData(pixels, width, height));
    if (data.kind === 'masks') {
      const masks = differenceMasks(oldPixels, newPixels, width, height, params, data.within);
      response = { id, masks: { old: await picture(masks.old), new: await picture(masks.new) } };
    } else {
      response = { id, bitmap: await picture(composeOverlay(oldPixels, newPixels, width, height, params).pixels) };
    }
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error) };
  } finally {
    older.close();
    newer.close();
  }
  const transfer = 'bitmap' in response ? [response.bitmap] : 'masks' in response ? [response.masks.old, response.masks.new] : [];
  self.postMessage(response, transfer);
};
