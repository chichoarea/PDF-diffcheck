import { pinchBetween, type Point } from './viewMath';

// What a hand does to a picture that is moved about in its frame: dragged,
// with the left button or with the wheel held down (as in CAD), or with a
// finger; two fingers move it and make it larger or smaller.

export interface GestureHandlers {
  /** A press: whatever moves by itself stops. */
  onStart?: () => void;
  /** Dragged by so many pixels. */
  onPan: (dx: number, dy: number) => void;
  /** Two fingers drawn apart or together, about a point of the frame. */
  onZoom: (factor: number, at: Point) => void;
  /** Pressed and let go in the same place, with the left button or a finger. */
  onClick?: (at: Point, event: PointerEvent) => void;
}

// A press that moves less than this is a click, not a drag.
const CLICK_SLOP_PX = 4;

/** Where in the frame an event is, in its pixels. */
export function pointIn(el: HTMLElement, event: MouseEvent): Point {
  const rect = el.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/** A press on a button that lies over the picture is not for the picture. */
export const isOnControl = (event: Event): boolean => event.target instanceof Element && event.target.closest('button') !== null;

export function listenGestures(el: HTMLElement, handlers: GestureHandlers, signal: AbortSignal): void {
  /** The button or the fingers held down, and where they are. */
  const down = new Map<number, Point>();
  let travelled = 0;
  let mayClick = false;

  // The wheel pressed down would start the browser's own scrolling (Windows).
  el.addEventListener('mousedown', (event) => event.button === 1 && event.preventDefault(), { signal });
  el.addEventListener(
    'pointerdown',
    (event) => {
      if ((event.button !== 0 && event.button !== 1) || isOnControl(event)) return;
      // Its button was let go where nothing said so, as over a menu.
      down.delete(event.pointerId);
      if (down.size === 2) return;
      handlers.onStart?.();
      travelled = down.size === 0 ? 0 : travelled;
      mayClick = down.size === 0 && event.button === 0;
      down.set(event.pointerId, pointIn(el, event));
      el.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  el.addEventListener(
    'pointermove',
    (event) => {
      const last = down.get(event.pointerId);
      if (!last) return;
      if (event.pointerType === 'mouse' && event.buttons === 0) {
        letGo(event, false);
        return;
      }
      const at = pointIn(el, event);
      const [dx, dy] = [at.x - last.x, at.y - last.y];
      if (dx === 0 && dy === 0) return;
      const before = [...down.values()];
      down.set(event.pointerId, at);
      travelled += Math.abs(dx) + Math.abs(dy);
      if (travelled < CLICK_SLOP_PX) return;
      el.dataset.dragging = 'true';
      if (down.size < 2) {
        handlers.onPan(dx, dy);
        return;
      }
      const now = [...down.values()];
      const pinch = pinchBetween([before[0]!, before[1]!], [now[0]!, now[1]!]);
      handlers.onPan(pinch.dx, pinch.dy);
      handlers.onZoom(pinch.factor, pinch.at);
    },
    { signal },
  );
  const letGo = (event: PointerEvent, click: boolean) => {
    if (!down.delete(event.pointerId) || down.size > 0) return;
    delete el.dataset.dragging;
    if (click && mayClick && travelled < CLICK_SLOP_PX) handlers.onClick?.(pointIn(el, event), event);
  };
  el.addEventListener('pointerup', (event) => letGo(event, true), { signal });
  el.addEventListener('pointercancel', (event) => letGo(event, false), { signal });
}
