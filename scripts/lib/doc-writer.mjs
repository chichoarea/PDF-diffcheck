// A small typesetter for synthetic test documents: reports and contracts whose
// text flows from line to line and page to page. Shared by the fixture
// generator and the tests, so no real document ever has to be committed.
//
// English is set in Courier and Japanese in the CID font of pdf-writer.mjs:
// both are a fixed width a character, so the lines can be broken without any
// font metrics.

import { Content, MM } from './pdf-writer.mjs';

export const A4 = { width: 210 * MM, height: 297 * MM };

const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);
/** How wide a text is set, in units of its size. */
const widthOf = (s) => (isAscii(s) ? 0.6 : 1) * [...s].length;
/** Characters a Japanese line may not start with: they hang over the margin instead. */
const NO_START = '、。，．）」』';

/**
 * Breaks a paragraph into lines of at most `room` (in units of the size).
 * @param {string} text
 * @param {number} room
 * @param {boolean} hyphenate break long English words at the end of a line
 * @returns {string[]}
 */
export function wrap(text, room, hyphenate = false) {
  const rows = [];
  if (!isAscii(text)) {
    const max = Math.floor(room);
    let row = '';
    for (const char of text) {
      if ([...row].length >= max && !NO_START.includes(char)) {
        rows.push(row);
        row = '';
      }
      row += char;
    }
    if (row !== '') rows.push(row);
    return rows;
  }
  const max = Math.floor(room / 0.6);
  let row = '';
  for (let word of text.split(' ')) {
    if (row === '') {
      row = word;
      continue;
    }
    if (row.length + 1 + word.length <= max) {
      row += ` ${word}`;
      continue;
    }
    // "exam-" / "ple": only words of plain lower-case letters, at least three on each side.
    const left = max - row.length - 2;
    if (hyphenate && /^[a-z]{7,}$/.test(word) && left >= 3) {
      const cut = Math.min(left, word.length - 3);
      row += ` ${word.slice(0, cut)}-`;
      word = word.slice(cut);
    }
    rows.push(row);
    row = word;
  }
  if (row !== '') rows.push(row);
  return rows;
}

/**
 * @typedef {{ heading: string }
 *   | { p: string }
 *   | { items: string[] }
 *   | { table: string[][], columns: number[], ruled?: { width: number, caption?: string } }} Block
 *   `items` are set one below the other without space between them.
 *   `columns` are where the cells of a table start, in points from the left margin.
 *   A table has a rule under each row; `ruled` ones are ruled into cells, `width`
 *   points wide, with `caption` right above them. A table that does not fit
 *   on the page goes on on the next one.
 *
 * @typedef {object} DocOptions
 * @property {number} [size] text size in points
 * @property {number} [leading] distance between two lines, in units of the size
 * @property {{ left: number, right: number, top: number, bottom: number }} [margin] in points
 * @property {number} [paragraphGap] empty lines after a block
 * @property {boolean} [hyphenate]
 * @property {{ left?: string, right?: string }} [header] on every page
 * @property {string} [footer] on every page, at the left
 * @property {((page: number, pages: number) => string) | null} [pageNumber] in the middle of the foot
 */

/**
 * Sets blocks of text as A4 pages for buildPdf().
 * @param {Block[]} blocks
 * @param {DocOptions} [options]
 */
export function typesetDocument(blocks, options = {}) {
  const {
    size = 10,
    leading = 1.5,
    margin = { left: 25 * MM, right: 25 * MM, top: 30 * MM, bottom: 28 * MM },
    paragraphGap = 1,
    hyphenate = false,
    header = {},
    footer = '',
    pageNumber = (page) => `- ${page} -`,
  } = options;
  const { width: W, height: H } = A4;
  const room = W - margin.left - margin.right;
  const pitch = size * leading;

  // First what stands where, then the pages: the page numbers may name the total.
  /** @type {{ x: number, top: number, size: number, text: string }[][]} */
  const pages = [[]];
  /** @type {{ page: number, x0: number, x1: number, top: number }[]} */
  const rules = [];
  /** Plumb rules: @type {{ page: number, x: number, top: number, bottom: number }[]} */
  const plumbs = [];
  let top = margin.top;
  const line = (height) => {
    if (top + height > H - margin.bottom) {
      pages.push([]);
      top = margin.top;
    }
    top += height;
    return top;
  };
  const put = (x, text, textSize = size) => {
    pages.at(-1).push({ x: margin.left + x, top, size: textSize, text });
  };

  for (const block of blocks) {
    if ('heading' in block) {
      line(pitch * 1.4);
      put(0, block.heading, size * 1.2);
    } else if ('p' in block) {
      for (const row of wrap(block.p, room / size, hyphenate)) {
        line(pitch);
        put(0, row);
      }
    } else if ('items' in block) {
      for (const item of block.items) {
        for (const row of wrap(item, (room - 2 * size) / size, hyphenate)) {
          line(pitch);
          put(2 * size, row);
        }
      }
    } else if (block.ruled) {
      const { width, caption } = block.ruled;
      const height = pitch * 1.3;
      const x1 = margin.left + width;
      // The rule above the first row of the table on a page, and the plumb rules down to the last.
      let start = null;
      const close = () => {
        if (!start) return;
        const bottom = rules.at(-1).top;
        for (const x of [...block.columns.map((column) => margin.left + column), x1]) {
          plumbs.push({ page: start.page, x, top: start.top, bottom });
        }
        start = null;
      };
      if (caption) {
        line(pitch);
        put(0, caption);
        top += pitch * 0.3;
      }
      for (const cells of block.table) {
        const page = pages.length;
        line(height);
        if (pages.length !== page) close();
        const above = top - height + pitch * 0.35;
        if (!start) {
          start = { page: pages.length - 1, top: above };
          rules.push({ page: pages.length - 1, x0: margin.left, x1, top: above });
        }
        cells.forEach((cell, n) => put(block.columns[n] + 3, cell));
        rules.push({ page: pages.length - 1, x0: margin.left, x1, top: top + pitch * 0.35 });
      }
      close();
    } else {
      for (const cells of block.table) {
        line(pitch * 1.2);
        cells.forEach((cell, n) => put(block.columns[n] + 3, cell));
        rules.push({ page: pages.length - 1, x0: margin.left, x1: W - margin.right, top: top + pitch * 0.35 });
      }
    }
    top += pitch * paragraphGap;
  }

  return pages.map((texts, index) => {
    const c = new Content();
    const text = (x, fromTop, textSize, string) => c.text(x, H - fromTop, textSize, string, { mono: true });
    if (header.left) text(margin.left, margin.top - 12 * MM, size * 0.9, header.left);
    if (header.right) {
      text(W - margin.right - widthOf(header.right) * size * 0.9, margin.top - 12 * MM, size * 0.9, header.right);
    }
    for (const item of texts) text(item.x, item.top, item.size, item.text);
    c.lineWidth(0.4);
    for (const rule of rules) {
      if (rule.page === index) c.line(rule.x0, H - rule.top, rule.x1, H - rule.top);
    }
    for (const rule of plumbs) {
      if (rule.page === index) c.line(rule.x, H - rule.top, rule.x, H - rule.bottom);
    }
    if (footer) text(margin.left, H - margin.bottom + 14 * MM, size * 0.9, footer);
    const number = pageNumber?.(index + 1, pages.length);
    if (number) text((W - widthOf(number) * size * 0.9) / 2, H - margin.bottom + 14 * MM, size * 0.9, number);
    return { ...A4, content: c };
  });
}
