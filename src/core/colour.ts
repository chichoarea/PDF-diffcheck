/**
 * Colours as they look: whether two stroke colours would be taken for the
 * same colour on a drawing.
 */

export type Lab = readonly [number, number, number];

const labs = new Map<string, Lab | null>();

/** An sRGB colour (#rrggbb) in CIE L*a*b* (D65); null for anything else (a pattern). */
export function labOf(color: string): Lab | null {
  let lab = labs.get(color);
  if (lab !== undefined) return lab;
  lab = null;
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (hex) {
    const [r, g, b] = [hex[1]!, hex[2]!, hex[3]!].map((part) => {
      const c = parseInt(part, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
    const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
    const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
    lab = [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  labs.set(color, lab);
  return lab;
}

const DEG = Math.PI / 180;

/** Hue angle in degrees, 0…360; 0 for a grey. */
const hueOf = (a: number, b: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / DEG + 360) % 360);

/**
 * How different two colours look: CIEDE2000 (Sharma, Wu and Dalal 2005).
 * About 1 is just noticeable side by side.
 */
export function colourDifference(p: Lab, q: Lab): number {
  const [l1, a1, b1] = p;
  const [l2, a2, b2] = q;
  const chroma = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(chroma ** 7 / (chroma ** 7 + 25 ** 7)));
  const c1 = Math.hypot((1 + g) * a1, b1);
  const c2 = Math.hypot((1 + g) * a2, b2);
  const h1 = hueOf((1 + g) * a1, b1);
  const h2 = hueOf((1 + g) * a2, b2);

  const dL = l2 - l1;
  const dC = c2 - c1;
  let dh = 0;
  if (c1 * c2 !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * DEG);

  const meanL = (l1 + l2) / 2;
  const meanC = (c1 + c2) / 2;
  let meanH = h1 + h2;
  if (c1 * c2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) meanH = (h1 + h2) / 2;
    else meanH = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const t =
    1 -
    0.17 * Math.cos((meanH - 30) * DEG) +
    0.24 * Math.cos(2 * meanH * DEG) +
    0.32 * Math.cos((3 * meanH + 6) * DEG) -
    0.2 * Math.cos((4 * meanH - 63) * DEG);
  const dTheta = 30 * Math.exp(-(((meanH - 275) / 25) ** 2));
  const rC = 2 * Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7));
  const sL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2);
  const sC = 1 + 0.045 * meanC;
  const sH = 1 + 0.015 * meanC * t;
  const rT = -Math.sin(2 * dTheta * DEG) * rC;
  const [l, c, h] = [dL / sL, dC / sC, dH / sH];
  return Math.sqrt(l * l + c * c + h * h + rT * c * h);
}

/**
 * Two stroke colours that would be taken for one another: no further apart
 * than `tolerance` (CIEDE2000). Black put out as a near black (#2c2e35 for
 * #000000) is black; a grey and a lighter grey are two colours. Anything that
 * is not a plain colour (a pattern) is only itself.
 */
export function sameColour(a: string, b: string, tolerance: number): boolean {
  if (a === b) return true;
  const [p, q] = [labOf(a), labOf(b)];
  return p !== null && q !== null && colourDifference(p, q) <= tolerance;
}
