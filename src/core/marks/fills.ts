import type { PageContent } from '../engine';
import { boundsOfPoints } from '../geometry';
import type { MarkParams } from '../params';
import { labOf } from '../colour';
import type { Fill } from './legend';

/** So light a colour is the paper: what is filled with it only hides what is under it. */
const PAPER = 97;

/** The small areas of a page that are filled with a colour: ● is not ○, and neither is a line. */
export function fillsOf({ paths }: Pick<PageContent, 'paths'>, params: MarkParams): Fill[] {
  const [least, most] = params.size;
  return paths.flatMap(({ fill, subpaths, layerOn }) => {
    if (!fill || !layerOn || fill.alpha === 0) return [];
    const { color } = fill;
    const lab = color === null ? null : labOf(color);
    if (lab && lab[0] > PAPER) return [];
    const box = boundsOfPoints(subpaths.flatMap((pieces) => pieces.flatMap((piece) => Array.from({ length: piece.length / 2 }, (_, n) => ({ x: piece[2 * n]!, y: piece[2 * n + 1]! })))));
    const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
    // A thin one is a line (see visibility.ts), and a small one a dot.
    return long >= least / 2 && long <= most && short >= least / 4 ? [{ box, color: color ?? 'pattern' }] : [];
  });
}
