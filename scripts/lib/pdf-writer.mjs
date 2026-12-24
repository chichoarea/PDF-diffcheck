// A minimal PDF writer for synthetic test drawings. Shared by the fixture
// generator and the tests, so no real drawing ever has to be committed.
//
// Japanese text needs no font file: it uses a CID font by name with the
// predefined UniJIS-UTF16-H CMap, which is enough for text extraction (the
// glyphs are drawn with whatever fallback font the viewer has).

import { createHash } from 'node:crypto';

export const MM = 72 / 25.4;
export const A3 = { width: 420 * MM, height: 297 * MM };
export const A1 = { width: 841 * MM, height: 594 * MM };

const n = (v) => Number(v.toFixed(3)).toString();
const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);
const utf16Hex = (s) => {
  let hex = '';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex}>`;
};

/** Content-stream builder. Coordinates are PDF user space: origin bottom-left, y up. */
export class Content {
  ops = [];
  /** The blend modes that are used, each a graphics state of the page by its name. */
  blends = new Set();

  raw(op) {
    this.ops.push(op);
    return this;
  }
  lineWidth(w) {
    return this.raw(`${n(w)} w`);
  }
  dash(pattern, phase = 0) {
    return this.raw(`[${pattern.map(n).join(' ')}] ${n(phase)} d`);
  }
  line(x1, y1, x2, y2) {
    return this.raw(`${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  }
  rect(x, y, w, h) {
    return this.raw(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re S`);
  }
  /** A cubic Bézier from (x0, y0) to (x3, y3). */
  curve(x0, y0, x1, y1, x2, y2, x3, y3) {
    return this.raw(`${n(x0)} ${n(y0)} m ${n(x1)} ${n(y1)} ${n(x2)} ${n(y2)} ${n(x3)} ${n(y3)} c S`);
  }
  /** Stroke colour, components 0…1. */
  strokeColor(r, g, b) {
    return this.raw(`${n(r)} ${n(g)} ${n(b)} RG`);
  }
  /**
   * A filled rectangle without an outline: white by default, which is how
   * drawings blank out what lies underneath. The fill colour is restored.
   */
  mask(x, y, w, h, [r, g, b] = [1, 1, 1]) {
    return this.raw(`q ${n(r)} ${n(g)} ${n(b)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f Q`);
  }
  /**
   * Draws `draw(this)` in a blend mode, "Darken" or "Multiply": what is under
   * it shows through, as under a highlighter.
   * @param {string} mode
   * @param {(c: Content) => void} draw
   */
  blended(mode, draw) {
    this.blends.add(mode);
    this.raw(`q /${mode} gs`);
    draw(this);
    return this.raw('Q');
  }
  /**
   * A gray raster image, written into the content stream itself. `gray` holds
   * `columns` × `rows` values 0 (black) … 255 (white), top row first.
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {number} columns
   * @param {number} rows
   * @param {ArrayLike<number>} gray
   */
  image(x, y, w, h, columns, rows, gray) {
    let hex = '';
    for (let i = 0; i < columns * rows; i++) hex += gray[i].toString(16).padStart(2, '0');
    return this.raw(
      `q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(y)} cm ` +
        `BI /W ${columns} /H ${rows} /CS /G /BPC 8 /F /AHx ID ${hex}> EI Q`,
    );
  }
  /**
   * Draws `draw(this)` clipped to a rectangle.
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {(c: Content) => void} draw
   */
  clipped(x, y, w, h, draw) {
    this.raw(`q ${n(x)} ${n(y)} ${n(w)} ${n(h)} re W n`);
    draw(this);
    return this.raw('Q');
  }
  /**
   * Draws `draw(this)` as optional content of the layer `name`, which must be
   * declared in buildPdf's `layers`.
   * @param {string} name
   * @param {(c: Content) => void} draw
   */
  layer(name, draw) {
    this.raw(`/OC /${name} BDC`);
    draw(this);
    return this.raw('EMC');
  }
  /**
   * Text with its baseline starting at (x, y). ASCII uses Helvetica (/F1),
   * anything else the Japanese CID font (/F2). `angle` is counter-clockwise
   * degrees; `invisible` text is in the file but paints nothing. `mono` sets
   * ASCII in Courier (/F3), every character 0.6 of the size wide, for layouts
   * that have to know how wide a line is; the Japanese font is 1 size a
   * character in any case. `vertical` sets Japanese down the page (/F4,
   * vertical writing): (x, y) is then the middle of its top.
   */
  text(x, y, size, string, { angle = 0, invisible = false, mono = false, vertical = false } = {}) {
    const rad = (angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const matrix = `${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(x)} ${n(y)} Tm`;
    const shown = isAscii(string) && !vertical
      ? `/${mono ? 'F3' : 'F1'} ${n(size)} Tf ${matrix} (${string.replace(/[\\()]/g, (c) => `\\${c}`)}) Tj`
      : `/${vertical ? 'F4' : 'F2'} ${n(size)} Tf ${matrix} ${utf16Hex(string)} Tj`;
    // Rendering mode 3 paints nothing: the text is there but cannot be seen.
    return this.raw(invisible ? `BT 3 Tr ${shown} 0 Tr ET` : `BT ${shown} ET`);
  }
  toString() {
    return this.ops.join('\n');
  }
}

/** The fonts of the letters that are not ASCII: Japanese, or Chinese on demand. */
const JAPANESE = { name: 'HeiseiKakuGo-W5', map: 'UniJIS-UTF16', ordering: 'Japan1', supplement: 6 };
const CHINESE = { name: 'STSong-Light', map: 'UniGB-UTF16', ordering: 'GB1', supplement: 4 };
/** @param {(text: string) => string} str writes a string object */
const fontObjects = (str, { name, map, ordering, supplement }) => [
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /${map}-H /DescendantFonts [5 0 R] >>`,
  `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${name} /CIDSystemInfo << /Registry ${str('Adobe')} /Ordering ${str(ordering)} /Supplement ${supplement} >> /FontDescriptor 6 0 R /DW 1000 >>`,
  `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 752 /Descent -271 /CapHeight 737 /StemV 114 >>`,
  '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
  `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /${map}-V /DescendantFonts [5 0 R] >>`,
];
const FONT_COUNT = 6;

// ---- Password protection: the standard security handler, 40-bit RC4
// (PDF 1.4, algorithms 3.1 to 3.4). Old and weak, which does not matter here:
// it is the simplest way to make a file that really cannot be opened without
// its password.

const PASSWORD_PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);
const bytesOf = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
const binary = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const md5 = (...parts) => {
  const hash = createHash('md5');
  for (const part of parts) hash.update(part);
  return new Uint8Array(hash.digest());
};
const padded = (password) => {
  const out = new Uint8Array(32);
  const bytes = bytesOf(password).subarray(0, 32);
  out.set(bytes);
  out.set(PASSWORD_PAD.subarray(0, 32 - bytes.length), bytes.length);
  return out;
};
function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}
function encryption(userPassword, ownerPassword) {
  const id = md5(bytesOf(`pdf-sabun fixture ${userPassword}`));
  const permissions = Uint8Array.from([0xfc, 0xff, 0xff, 0xff]); // /P -4: everything allowed
  const owner = rc4(md5(padded(ownerPassword)).subarray(0, 5), padded(userPassword));
  const key = md5(padded(userPassword), owner, permissions, id).subarray(0, 5);
  const user = rc4(key, PASSWORD_PAD);
  return {
    id,
    dictionary: `<< /Filter /Standard /V 1 /R 2 /O <${hexOf(owner)}> /U <${hexOf(user)}> /P -4 >>`,
    /** Encrypts the bytes of a string or stream that belongs to object `number`. */
    apply(number, bytes) {
      const objectKey = md5(key, Uint8Array.from([number & 255, (number >> 8) & 255, (number >> 16) & 255, 0, 0]));
      return rc4(objectKey.subarray(0, 10), bytes);
    },
  };
}

/**
 * Serialises pages into a PDF file.
 * @param {{ width: number, height: number, content: Content | string, rotate?: number, notes?: { title: string, says: string, box: [number, number, number, number] }[] }[]} pages
 *   `notes` are annotations that paint nothing: whose they are, what they say,
 *   and the lower left and upper right corner of where. AutoCAD writes such
 *   beside text that it draws as lines.
 * @param {{ layers?: { name: string, on: boolean }[], userPassword?: string, ownerPassword?: string, info?: Record<string, string>, chinese?: boolean }} [options]
 *   `layers` declares optional-content groups for Content.layer(); a layer
 *   that is not `on` is hidden by default. A password encrypts the file: with
 *   a `userPassword` it cannot be opened without one, with only an
 *   `ownerPassword` it opens as usual. `info` is the document information
 *   dictionary, as { CreationDate: "D:20250314120000Z" }. `chinese` sets
 *   what is not ASCII in a Chinese font instead of the Japanese one.
 * @returns {Uint8Array}
 */
export function buildPdf(pages, { layers = [], userPassword, ownerPassword, info, chinese = false } = {}) {
  const lock =
    userPassword !== undefined || ownerPassword !== undefined
      ? encryption(userPassword ?? '', ownerPassword ?? userPassword ?? '')
      : null;
  // Strings and streams are encrypted with a key of the object they are in.
  const str = (number) => (text) =>
    lock ? `<${hexOf(lock.apply(number, bytesOf(text)))}>` : `(${text})`;
  const objects = [];
  const firstLayer = 3 + FONT_COUNT; // 1 catalog, 2 pages, 3-8 fonts
  const firstPage = firstLayer + layers.length;
  const kids = pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ');
  const layerRef = (_, i) => `${firstLayer + i} 0 R`;
  const refs = (list) => list.map(layerRef).join(' ');
  const hidden = layers.map((layer, i) => (layer.on ? '' : layerRef(layer, i))).filter(Boolean);
  const optionalContent =
    layers.length === 0
      ? ''
      : ` /OCProperties << /OCGs [${refs(layers)}] /D << /Order [${refs(layers)}] /OFF [${hidden.join(' ')}] >> >>`;
  const properties =
    layers.length === 0
      ? ''
      : ` /Properties << ${layers.map((layer, i) => `/${layer.name} ${layerRef(layer, i)}`).join(' ')} >>`;
  objects.push(`<< /Type /Catalog /Pages 2 0 R${optionalContent} >>`);
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  // The only font object with strings is the CID font, object 5.
  objects.push(...fontObjects(str(5), chinese ? CHINESE : JAPANESE));
  layers.forEach((layer, i) => objects.push(`<< /Type /OCG /Name ${str(firstLayer + i)(layer.name)} >>`));
  pages.forEach((page, i) => {
    const plain = page.content.toString();
    const stream = lock ? binary(lock.apply(firstPage + i * 2 + 1, bytesOf(plain))) : plain;
    const blends = [...(page.content.blends ?? [])].map((mode) => `/${mode} << /BM /${mode} >>`);
    const states = blends.length > 0 ? ` /ExtGState << ${blends.join(' ')} >>` : '';
    const rotate = page.rotate ? ` /Rotate ${page.rotate}` : '';
    const own = str(firstPage + i * 2);
    const noted = page.notes?.map(({ title, says, box }) => `<< /Type /Annot /Subtype /Square /F 64 /Rect [${box.map(n).join(' ')}] /T ${own(title)} /Contents ${own(says)} >>`);
    const annotations = noted ? ` /Annots [${noted.join(' ')}]` : '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.width)} ${n(page.height)}]${rotate}${annotations} ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 7 0 R /F4 8 0 R >>${properties}${states} >> /Contents ${firstPage + i * 2 + 1} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  // The document information dictionary, as { CreationDate: 'D:…', … }.
  let infoRef = '';
  if (info) {
    const number = objects.length + 1;
    const entries = Object.entries(info).map(([key, value]) => `/${key} ${str(number)(value)}`);
    objects.push(`<< ${entries.join(' ')} >>`);
    infoRef = ` /Info ${number} 0 R`;
  }

  if (lock) objects.push(lock.dictionary);

  // One character is one byte: ASCII, or the bytes of an encrypted stream.
  let out = '%PDF-1.5\n';
  const offsets = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  const protection = lock
    ? ` /Encrypt ${objects.length} 0 R /ID [<${hexOf(lock.id)}> <${hexOf(lock.id)}>]`
    : '';
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef}${protection} >>\nstartxref\n${xref}\n%%EOF\n`;
  return bytesOf(out);
}
