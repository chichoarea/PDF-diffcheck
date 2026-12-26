import type { Rect, Size } from '../core/geometry';
import { labelSpots } from './labels';
import { largestFirst, markClass, mergeOverlapping, overlaps, type Marker } from './markers';
import type { ViewTransform } from './viewMath';

const SVG = 'http://www.w3.org/2000/svg';

// What is marked is coloured a little beyond its box, in page points.
const PAD = 2;
/** An old-value label is as tall as this on screen whatever the zoom (.marker-label)… */
const LABEL_HEIGHT = 18;
/** …and no wider than this. */
const LABEL_MAX_WIDTH = 320;

/** The old value beside a marker: all of it, and what of it differs. */
interface Label {
  marker: Marker;
  texts: { el: HTMLDivElement; width: number }[];
}

export const pad = (r: Rect, by = PAD): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

/** Words found on a page: the boxes of each, and which of them was gone to; -1 for none. */
export interface Found {
  places: readonly (readonly Rect[])[];
  at: number;
}

const NOTHING: Found = { places: [], at: -1 };

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

const rectAttrs = (r: Rect) => ({ x: r.x, y: r.y, width: r.width, height: r.height });

/**
 * A caret for a place where the other file has text and this one has none:
 * an upright bar as tall as the line, standing on a small solid wedge, the
 * way an insertion is marked by hand.
 */
export function caretPath(at: Rect): string {
  const foot = at.y + at.height + 1;
  const wedge = Math.min(3.5, at.height * 0.35);
  return (
    `M${at.x} ${at.y - 1}V${foot}` +
    `M${at.x} ${foot}L${at.x + wedge} ${foot + wedge * 1.4}H${at.x - wedge}Z`
  );
}

/** A box as part of a path. */
const outline = ({ x, y, width, height }: Rect) => `M${x} ${y}h${width}v${height}h${-width}Z`;

// Distance between the lines of the hatch, in screen pixels.
const HATCH_STEP = 7;
let hatchCount = 0;

/**
 * The change markers of one page, drawn over it.
 *
 * Shapes live in page coordinates inside one group, so following the view is
 * a single attribute update; strokes keep their on-screen width
 * (non-scaling-stroke, see app.css). The marks are multiplied with the page:
 * paper takes their colour, and every line of the drawing stays as it is. Old-value labels are HTML at a fixed
 * size, placed in pane pixels: page by page only where there is room for them
 * at this zoom, so that they cover nothing (see labelSpots).
 */
export class MarkerLayer {
  readonly #svg: SVGSVGElement;
  readonly #group: SVGGElement;
  /** Lowers the contrast of what did not change: under the marks, and not multiplied as they are. */
  readonly #veil: SVGSVGElement;
  readonly #veilGroup: SVGGElement;
  /** The diagonal hatch that fills 未説明 regions. */
  readonly #hatch: SVGPatternElement;
  readonly #labels: HTMLDivElement;
  /** The words looked for, over the marks. */
  readonly #found: SVGGElement;
  #foundAt: Found = NOTHING;
  #page: Size | null = null;
  #markers: readonly Marker[] = [];
  #dim = false;
  /** The shapes of each item: several where its text runs over several lines. */
  #shapes = new Map<string, SVGElement[]>();
  #labelsOf: Label[] = [];
  /** Labels whose width is not known yet: it is only there once they are drawn. */
  #unmeasured = false;
  #selected: string | null = null;
  /** Drawn like the selected one: the items picked to be marked in one go. */
  #picked: ReadonlySet<string> = new Set();
  #view: ViewTransform = { scale: 1, tx: 0, ty: 0 };
  #pane: Size = { width: 0, height: 0 };
  #visible = true;

  constructor(host: HTMLElement) {
    this.#svg = svg('svg', { class: 'markers is-multiplied' });
    this.#group = svg('g', {});
    this.#hatch = svg('pattern', {
      id: `hatch-${++hatchCount}`,
      patternUnits: 'userSpaceOnUse',
      width: HATCH_STEP,
      height: HATCH_STEP,
      patternTransform: 'rotate(45)',
    });
    const middle = HATCH_STEP / 2;
    this.#hatch.append(
      svg('line', { class: 'hatch-line', x1: middle, y1: 0, x2: middle, y2: HATCH_STEP }),
    );
    const defs = svg('defs', {});
    defs.append(this.#hatch);
    this.#found = svg('g', {});
    this.#svg.append(defs, this.#group, this.#found);
    this.#veil = svg('svg', { class: 'markers' });
    this.#veilGroup = svg('g', {});
    this.#veil.append(this.#veilGroup);
    this.#labels = document.createElement('div');
    this.#labels.className = 'marker-labels';
    host.append(this.#veil, this.#svg, this.#labels);
  }

  get markers(): readonly Marker[] {
    return this.#markers;
  }

  setPage(page: Size | null): void {
    this.#page = page;
    this.#rebuild();
  }

  /** `dim` lowers the contrast of everything outside the markers. */
  setMarkers(markers: readonly Marker[], dim: boolean): void {
    this.#markers = markers;
    this.#dim = dim;
    this.#rebuild();
  }

  /** The words looked for (see find.ts), and the one gone to. */
  setFound(found: Found): void {
    const { places, at } = this.#foundAt;
    const same = found.places === places || (found.places.length === 0 && places.length === 0);
    this.#foundAt = found;
    if (same && found.at === at) return;
    // One shape for all of them: a figure looked for is on a dense drawing
    // ten thousand times.
    const shape = (name: string, of: readonly (readonly Rect[])[]) =>
      of.length > 0 ? [svg('path', { class: name, d: of.flat().map((box) => outline(pad(box, 1))).join('') })] : [];
    this.#found.replaceChildren(
      ...shape('found', found.places.filter((_, n) => n !== found.at)),
      ...shape('found is-current', found.places.slice(found.at, found.at < 0 ? 0 : found.at + 1)),
    );
    if (!same) this.#drawVeil();
  }

  setView(view: ViewTransform, pane: Size): void {
    this.#view = view;
    this.#pane = pane;
    for (const group of [this.#group, this.#veilGroup, this.#found]) {
      group.setAttribute('transform', `matrix(${view.scale} 0 0 ${view.scale} ${view.tx} ${view.ty})`);
    }
    // The hatch keeps its spacing on screen, whatever the zoom.
    this.#hatch.setAttribute('patternTransform', `scale(${1 / view.scale}) rotate(45)`);
    this.#placeLabels();
  }

  setSelected(id: string | null, picked: ReadonlySet<string>): void {
    this.#selected = id;
    this.#picked = picked;
    for (const [of, shapes] of this.#shapes) {
      for (const shape of shapes) shape.classList.toggle('is-selected', this.#stands(of));
    }
    this.#placeLabels();
  }

  /** The item stands out from the others. */
  #stands(id: string): boolean {
    return id === this.#selected || this.#picked.has(id);
  }

  flash(id: string): void {
    const shapes = this.#shapes.get(id) ?? [];
    for (const shape of shapes) shape.classList.remove('is-flash');
    void shapes[0]?.getBoundingClientRect(); // restart the animation
    for (const shape of shapes) shape.classList.add('is-flash');
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    this.#svg.toggleAttribute('hidden', !visible);
    this.#veil.toggleAttribute('hidden', !visible);
    this.#labels.hidden = !visible;
    if (visible) this.#placeLabels();
  }

  destroy(): void {
    this.#veil.remove();
    this.#svg.remove();
    this.#labels.remove();
  }

  #drawVeil(): void {
    this.#veilGroup.replaceChildren();
    const page = this.#page;
    if (!page || !this.#dim) return;
    // One path: the page, with a hole at every marker (even-odd), so the
    // changes keep the drawing's full contrast. None where something is
    // only missing: what is there did not change, and on a grey area the
    // hole looked like a mark of its own.
    const there = this.#markers.filter((marker) => !marker.absent);
    const words = this.#foundAt.places.flat().map((box) => pad(box, 1));
    const holes = mergeOverlapping([...there.map((m) => pad(m.box)), ...words]);
    const d = `M0 0H${page.width}V${page.height}H0Z${holes.map(outline).join('')}`;
    this.#veilGroup.append(svg('path', { class: 'veil', d, 'fill-rule': 'evenodd' }));
  }

  #rebuild(): void {
    this.#drawVeil();
    this.#shapes = new Map();
    this.#labelsOf = [];
    // Coloured first, and drawn over that what is a line of its own.
    const washes: SVGElement[] = [];
    const lines: SVGElement[] = [];
    const labels: HTMLDivElement[] = [];
    const page = this.#page;

    if (page) {
      for (const marker of largestFirst(this.#markers)) {
        const box = rectAttrs(pad(marker.box));
        const mark = svg(marker.caret ? 'path' : 'rect', {
          class: markClass(marker),
          'data-kind': marker.kind,
          ...(marker.caret ? { d: caretPath(marker.box) } : box),
        });
        if (this.#stands(marker.id)) mark.classList.add('is-selected');
        const shapes = this.#shapes.get(marker.id);
        if (shapes) shapes.push(mark);
        else this.#shapes.set(marker.id, [mark]);
        (marker.caret || marker.absent ? lines : washes).push(mark);

        if (marker.ghost) lines.push(svg('rect', { class: 'marker-place', 'data-kind': 'moved', ...rectAttrs(pad(marker.ghost)) }));
        if (marker.link) {
          const { from, to } = marker.link;
          lines.push(svg('line', { class: 'marker-link', x1: from.x, y1: from.y, x2: to.x, y2: to.y }));
        }
        if (marker.kind === 'unexplained') {
          washes.push(svg('rect', { class: 'marker-hatch', fill: `url(#${this.#hatch.id})`, ...box }));
        }

        if (marker.label !== null) {
          const texts = [marker.label, ...(marker.room && marker.short ? [marker.short] : [])].map((text) => {
            const el = document.createElement('div');
            el.className = 'marker-label';
            el.textContent = text;
            el.hidden = true;
            return { el, width: 0 };
          });
          this.#labelsOf.push({ marker, texts });
          labels.push(...texts.map(({ el }) => el));
        }
      }
    }

    this.#group.replaceChildren(...washes, ...lines);
    this.#labels.replaceChildren(...labels);
    this.#unmeasured = labels.length > 0;
    this.#placeLabels();
  }

  /** How wide the labels are: all shown at once, and laid out once. */
  #measure(): void {
    const texts = this.#labelsOf.flatMap((label) => label.texts);
    for (const { el } of texts) el.hidden = false;
    for (const text of texts) text.width = text.el.offsetWidth;
    // Of a view that does not show them, there is nothing to measure yet.
    this.#unmeasured = texts.some(({ width }) => width === 0);
  }

  #placeLabels(): void {
    if (!this.#visible) return;
    if (this.#unmeasured) this.#measure();
    const { scale, tx, ty } = this.#view;
    const pane = { x: 0, y: 0, ...this.#pane };
    const taken: Rect[] = [];
    // The selected item's first: where two want one place, it has it.
    const order = [...this.#labelsOf].sort((a, b) => Number(b.marker.id === this.#selected) - Number(a.marker.id === this.#selected));
    for (const { marker, texts } of order) {
      if (!marker.room) {
        this.#placeOnFrame(marker, texts[0]!.el);
        continue;
      }
      let placed = false;
      for (const { el, width } of texts) {
        const spot = placed
          ? undefined
          : labelSpots(marker.room, scale, { width, height: LABEL_HEIGHT }, marker.cell ? 0 : PAD)
              .map((at): Rect => ({ x: at.x + tx, y: at.y + ty, width, height: LABEL_HEIGHT }))
              .find((at) => overlaps(at, pane) && !taken.some((other) => overlaps(at, other)));
        el.hidden = !spot;
        if (!spot) continue;
        placed = true;
        taken.push(spot);
        el.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
      }
    }
  }

  /**
   * Flowing text, line under line, has no room beside it: there the label
   * sits on the frame's upper left corner, once the frame is as tall as it is
   * (on a page seen from further away it would be bigger than the text it is
   * about), or the item is selected.
   */
  #placeOnFrame(marker: Marker, el: HTMLDivElement): void {
    const { scale, tx, ty } = this.#view;
    const box = pad(marker.box);
    const x = box.x * scale + tx;
    const y = box.y * scale + ty;
    // Over a cell of a table there is another, whose text the label would
    // lie on: it goes half into the cell, where there is room over the
    // text once the cell is twice as high.
    const least = marker.cell ? 2 * LABEL_HEIGHT : LABEL_HEIGHT;
    const show =
      (box.height * scale >= least || marker.id === this.#selected) &&
      x < this.#pane.width &&
      y < this.#pane.height + 24 &&
      x + box.width * scale > 0 &&
      y > 0;
    el.hidden = !show;
    // A long one no wider than its cell: beside it are other cells, or the
    // drawing. (A figure is shown whole, however narrow the cell.)
    el.style.maxWidth = marker.cell ? `${Math.min(LABEL_MAX_WIDTH, Math.max(LABEL_MAX_WIDTH / 2, box.width * scale))}px` : '';
    if (show) el.style.transform = `translate(${x}px, ${y}px) translateY(${marker.cell ? '-50%' : '-100%'})`;
  }
}
