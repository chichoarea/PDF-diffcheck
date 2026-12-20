import type { Rect, Size } from '../core/geometry';
import { mergeOverlapping, type Marker } from './markers';
import type { ViewTransform } from './viewMath';

const SVG = 'http://www.w3.org/2000/svg';

// Frames sit a little outside the text they mark, in page points.
const PAD = 2;
// An old-value label is as tall as this on screen whatever the zoom. It is
// shown once its marker is as tall: on a page seen from further away it
// would be bigger than the text it is about and lie over the text around it.
// The label of the selected item is shown at any zoom.
const LABEL_MIN_PX = 18;

export const pad = (r: Rect): Rect => ({
  x: r.x - PAD,
  y: r.y - PAD,
  width: r.width + 2 * PAD,
  height: r.height + 2 * PAD,
});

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

// Distance between the lines of the hatch, in screen pixels.
const HATCH_STEP = 7;
let hatchCount = 0;

/**
 * The change markers of one page, drawn over it.
 *
 * Shapes live in page coordinates inside one group, so following the view is
 * a single attribute update; strokes keep their on-screen width
 * (non-scaling-stroke, see app.css). Old-value labels are HTML at a fixed
 * size, placed in pane pixels.
 */
export class MarkerLayer {
  readonly #svg: SVGSVGElement;
  readonly #group: SVGGElement;
  /** The diagonal hatch that fills 未説明 regions. */
  readonly #hatch: SVGPatternElement;
  readonly #labels: HTMLDivElement;
  #page: Size | null = null;
  #markers: readonly Marker[] = [];
  #dim = false;
  /** The shapes of each item: several where its text runs over several lines. */
  #frames = new Map<string, SVGElement[]>();
  #labelEls: { marker: Marker; el: HTMLDivElement }[] = [];
  #selected: string | null = null;
  #view: ViewTransform = { scale: 1, tx: 0, ty: 0 };
  #pane: Size = { width: 0, height: 0 };
  #visible = true;

  constructor(host: HTMLElement) {
    this.#svg = svg('svg', { class: 'markers' });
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
    this.#svg.append(defs, this.#group);
    this.#labels = document.createElement('div');
    this.#labels.className = 'marker-labels';
    host.append(this.#svg, this.#labels);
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

  setView(view: ViewTransform, pane: Size): void {
    this.#view = view;
    this.#pane = pane;
    this.#group.setAttribute(
      'transform',
      `matrix(${view.scale} 0 0 ${view.scale} ${view.tx} ${view.ty})`,
    );
    // The hatch keeps its spacing on screen, whatever the zoom.
    this.#hatch.setAttribute('patternTransform', `scale(${1 / view.scale}) rotate(45)`);
    this.#placeLabels();
  }

  setSelected(id: string | null): void {
    for (const frame of this.#of(this.#selected)) frame.classList.remove('is-selected');
    this.#selected = id;
    for (const frame of this.#of(id)) frame.classList.add('is-selected');
    this.#placeLabels();
  }

  flash(id: string): void {
    const frames = this.#of(id);
    for (const frame of frames) frame.classList.remove('is-flash');
    void frames[0]?.getBoundingClientRect(); // restart the animation
    for (const frame of frames) frame.classList.add('is-flash');
  }

  #of(id: string | null): SVGElement[] {
    return (id === null ? undefined : this.#frames.get(id)) ?? [];
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    this.#svg.toggleAttribute('hidden', !visible);
    this.#labels.hidden = !visible;
    if (visible) this.#placeLabels();
  }

  destroy(): void {
    this.#svg.remove();
    this.#labels.remove();
  }

  #rebuild(): void {
    this.#frames = new Map();
    this.#labelEls = [];
    const shapes: SVGElement[] = [];
    const labels: HTMLDivElement[] = [];
    const page = this.#page;

    if (page && this.#dim) {
      // One path: the page, with a hole at every marker (even-odd), so the
      // changes keep the drawing's full contrast.
      let d = `M0 0H${page.width}V${page.height}H0Z`;
      for (const hole of mergeOverlapping(this.#markers.map((m) => pad(m.box)))) {
        d += `M${hole.x} ${hole.y}h${hole.width}v${hole.height}h${-hole.width}Z`;
      }
      shapes.push(svg('path', { class: 'veil', d, 'fill-rule': 'evenodd' }));
    }

    if (page) {
      for (const marker of this.#markers) {
        if (marker.ghost) {
          shapes.push(svg('rect', { class: 'marker-ghost', ...rectAttrs(pad(marker.ghost)) }));
        }
        if (marker.link) {
          const { from, to } = marker.link;
          shapes.push(
            svg('line', { class: 'marker-link', x1: from.x, y1: from.y, x2: to.x, y2: to.y }),
          );
        }
        if (marker.kind === 'unexplained') {
          shapes.push(
            svg('rect', {
              class: 'marker-hatch',
              fill: `url(#${this.#hatch.id})`,
              ...rectAttrs(pad(marker.box)),
            }),
          );
        }
        const frame = marker.caret
          ? svg('path', { class: 'marker-caret', 'data-kind': marker.kind, d: caretPath(marker.box) })
          : svg('rect', {
              class: marker.tint ? 'marker is-tint' : 'marker',
              'data-kind': marker.kind,
              ...rectAttrs(pad(marker.box)),
            });
        if (marker.id === this.#selected) frame.classList.add('is-selected');
        const frames = this.#frames.get(marker.id);
        if (frames) frames.push(frame);
        else this.#frames.set(marker.id, [frame]);
        shapes.push(frame);

        if (marker.label !== null) {
          const el = document.createElement('div');
          el.className = 'marker-label';
          el.textContent = marker.label;
          el.hidden = true;
          this.#labelEls.push({ marker, el });
          labels.push(el);
        }
      }
    }

    this.#group.replaceChildren(...shapes);
    this.#labels.replaceChildren(...labels);
    this.#placeLabels();
  }

  #placeLabels(): void {
    if (!this.#visible) return;
    const { scale, tx, ty } = this.#view;
    for (const { marker, el } of this.#labelEls) {
      const box = pad(marker.box);
      const x = box.x * scale + tx;
      const y = box.y * scale + ty;
      const show =
        (box.height * scale >= LABEL_MIN_PX || marker.id === this.#selected) &&
        x < this.#pane.width &&
        y < this.#pane.height + 24 &&
        x + box.width * scale > 0 &&
        y > 0;
      el.hidden = !show;
      // Sits on top of the frame's upper-left corner.
      if (show) el.style.transform = `translate(${x}px, ${y}px) translateY(-100%)`;
    }
  }
}
