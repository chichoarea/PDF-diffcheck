import type { PdfDocument } from '../core/engine';
import type { ChangeItem, PageReport } from '../core/report';
import { CLIPPING, clippingOf, type Half } from '../viewer/clipping';

type Doc = PdfDocument<HTMLCanvasElement>;

/** Over each half, a strip that says which file it is; between the two, a gap. */
const HEAD = 28;
const GAP = 12;
/** In English whatever the page is in: it is what the model is told to look for (see core/ai/prompt.ts). */
const NAMES = { old: 'OLD', new: 'NEW' } as const;
const FRAME = '#e00000';

async function drawHalf(doc: Doc, half: Half): Promise<HTMLCanvasElement | null> {
  const canvas = document.createElement('canvas');
  canvas.width = CLIPPING.width;
  canvas.height = CLIPPING.height;
  return (await doc.render(canvas, half.region).done) ? canvas : null;
}

/** The place of a change in both files, side by side with a frame round it (see viewer/clipping.ts): a PNG in base64; null where neither file has the page. */
export async function drawClipping(item: ChangeItem, page: PageReport, older: Doc, newer: Doc): Promise<string | null> {
  const halves = clippingOf(item, page);
  const [old, now] = await Promise.all([halves.old && drawHalf(older, halves.old), halves.new && drawHalf(newer, halves.new)]);
  if (!old && !now) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 2 * CLIPPING.width + GAP;
  canvas.height = HEAD + CLIPPING.height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#808080';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const place = (side: 'old' | 'new', left: number, picture: HTMLCanvasElement | null, half: Half | null) => {
    context.fillStyle = '#202020';
    context.fillRect(left, 0, CLIPPING.width, HEAD);
    context.fillStyle = '#ffffff';
    context.font = '600 18px sans-serif';
    context.textBaseline = 'middle';
    context.fillText(picture ? NAMES[side] : `${NAMES[side]}: no such page`, left + 10, HEAD / 2 + 1);
    if (!picture) return;
    context.drawImage(picture, left, HEAD);
    if (!half?.frame) return;
    context.save();
    context.beginPath();
    context.rect(left, HEAD, CLIPPING.width, CLIPPING.height);
    context.clip();
    context.strokeStyle = FRAME;
    context.lineWidth = 2;
    context.setLineDash(half.frame.absent ? [8, 6] : []);
    context.strokeRect(left + half.frame.x, HEAD + half.frame.y, half.frame.width, half.frame.height);
    context.restore();
  };
  place('old', 0, old, halves.old);
  place('new', CLIPPING.width + GAP, now, halves.new);
  return canvas.toDataURL('image/png').split(',')[1]!;
}
