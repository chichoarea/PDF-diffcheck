import type { NotedText } from '../core/engine';

// AutoCAD plots text in its own line fonts (SHX) as lines: a PDF of such a
// drawing has not one letter in it. From release 2016 on it writes beside
// each what it says, as an annotation nobody sees, so that the drawing can be
// searched. Nothing else tells these from the notes a reader puts in.

/** Whose the annotations are, as AutoCAD writes it. */
const AUTOCAD = 'AutoCAD SHX Text';

/** As much of what pdf.js says of an annotation as is used here. */
export interface PdfjsAnnotation {
  rect?: readonly number[];
  titleObj?: { str?: string };
  contentsObj?: { str?: string };
}

/** AutoCAD's codes within a text: a diameter, a degree, plus or minus, a percent sign, and where a line under it begins and ends. */
const CODES: Record<string, string> = { c: 'Ø', d: '°', p: '±', '%': '%', u: '', o: '', k: '' };

/** The texts AutoCAD noted on a page. `viewport` is its transform to page coordinates. */
export function notedTexts(annotations: readonly PdfjsAnnotation[], [a, b, c, d, e, f]: readonly number[]): NotedText[] {
  return annotations.flatMap(({ rect, titleObj, contentsObj }) => {
    if (titleObj?.str !== AUTOCAD || rect?.length !== 4) return [];
    const str = (contentsObj?.str ?? '').replace(/%%([cdpuok%])/giu, (_, code: string) => CODES[code.toLowerCase()]!).trim();
    if (str === '') return [];
    const [x0, y0, x1, y1] = rect as [number, number, number, number];
    const [ax, ay, bx, by] = [a! * x0 + c! * y0 + e!, b! * x0 + d! * y0 + f!, a! * x1 + c! * y1 + e!, b! * x1 + d! * y1 + f!];
    return [{ str, bbox: { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) } }];
  });
}
