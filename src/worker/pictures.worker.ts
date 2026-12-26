/// <reference lib="webworker" />
import { hasColour, takeColours } from '../core/grey';
import { composeOverlay, differenceMasks } from '../core/overlay';
import type { PictureRequest, PictureResponse } from './picturesProtocol';

// Computes pictures off the main thread. 重ね: two rendered pages in, one
// red / green / gray picture out. The crops of a 未説明 item: two see-through
// pictures out instead, red on the old crop, green on the new. 単体 and 並列:
// one page in, the same without its colours out.

declare const self: DedicatedWorkerGlobalScope;

let canvas: OffscreenCanvas | null = null;

function pixelsOf(bitmap: ImageBitmap): Uint8ClampedArray<ArrayBuffer> {
  if (!canvas || canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  }
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.clearRect(0, 0, bitmap.width, bitmap.height);
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

const picture = (pixels: Uint8ClampedArray<ArrayBuffer>, { width, height }: ImageBitmap) =>
  createImageBitmap(new ImageData(pixels, width, height));

async function answer(request: PictureRequest): Promise<PictureResponse> {
  const { id } = request;
  if (request.kind === 'grey') {
    const { page } = request;
    const pixels = pixelsOf(page);
    if (!hasColour(pixels, page.width, page.height)) return { id, grey: null };
    takeColours(pixels);
    return { id, grey: await picture(pixels, page) };
  }
  const { older, newer, params, palette } = request;
  const { width, height } = newer;
  const oldPixels = pixelsOf(older);
  const newPixels = pixelsOf(newer);
  if (request.kind === 'masks') {
    const masks = differenceMasks(oldPixels, newPixels, width, height, params, palette, request.within);
    return { id, masks: { old: await picture(masks.old, newer), new: await picture(masks.new, newer) } };
  }
  return { id, bitmap: await picture(composeOverlay(oldPixels, newPixels, width, height, params, palette).pixels, newer) };
}

function transferred(response: PictureResponse): Transferable[] {
  if ('bitmap' in response) return [response.bitmap];
  if ('masks' in response) return [response.masks.old, response.masks.new];
  if ('grey' in response && response.grey) return [response.grey];
  return [];
}

self.onmessage = async ({ data }: MessageEvent<PictureRequest>) => {
  let response: PictureResponse;
  try {
    response = await answer(data);
  } catch (error) {
    response = { id: data.id, error: error instanceof Error ? error.message : String(error) };
  } finally {
    for (const bitmap of data.kind === 'grey' ? [data.page] : [data.older, data.newer]) bitmap.close();
  }
  self.postMessage(response, transferred(response));
};
