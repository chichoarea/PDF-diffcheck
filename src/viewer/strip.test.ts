import { describe, expect, it } from 'vitest';
import { applyToRect } from '../core/geometry';
import { allOfPage, arriveAtPage, drawOrder, drawScale, goesAlong, heightOf, nearestPage, offTop, onPaper, pageInView, pageOf, pagesIn, pagesNear, singlePage, stripOf, viewOfPage, viewOfStrip } from './strip';
import { fitWidthTransform, type ViewTransform } from './viewMath';

const A4 = { width: 595, height: 842 };
const LANDSCAPE = { width: 842, height: 595 };
const SLIDE = { width: 960, height: 540 };
const pane = { width: 611, height: 700 };
const many = (n: number, size = A4) => Array.from({ length: n }, () => size);

describe('stripOf: the pages of a file, one under the other', () => {
  it('begins at the top of the first page and ends at the bottom of the last', () => {
    const strip = stripOf(many(3));
    const [first, second, third] = strip.pages;
    expect(first!.rect).toEqual({ x: 0, y: 0, width: 595, height: 842 });
    const gap = second!.rect.y - 842;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(20);
    expect(third!.rect.y).toBeCloseTo(2 * (842 + gap));
    expect(strip.extent).toEqual({ x: 0, y: 0, width: 595, height: third!.rect.y + 842 });
  });

  it('has every page as wide as the others: one on its side is not cut off, nor makes the others small', () => {
    const strip = stripOf([A4, LANDSCAPE, A4]);
    for (const { rect } of strip.pages) {
      expect(rect.x).toBe(0);
      expect(rect.width).toBeCloseTo(595);
    }
    expect(strip.pages[1]!.rect.height).toBeCloseTo((595 * 595) / 842);
    expect(strip.pages[2]!.frame.scale).toBe(1);
  });

  it('places what is on a page by the frame of the page', () => {
    const { frame, rect, size } = stripOf([A4, LANDSCAPE]).pages[1]!;
    const whole = applyToRect(frame, { x: 0, y: 0, ...size });
    expect(whole.y).toBeCloseTo(rect.y);
    expect(whole.height).toBeCloseTo(rect.height);
  });
});

describe('singlePage: a file read page by page', () => {
  it('is that page alone, in its own points', () => {
    const strip = singlePage([A4, LANDSCAPE, A4], 1);
    expect(strip.pages).toHaveLength(1);
    expect(strip.pages[0]).toMatchObject({ page: 1, frame: { scale: 1, dx: 0, dy: 0 } });
    expect(strip.extent).toEqual({ x: 0, y: 0, ...LANDSCAPE });
    expect(pageOf(strip, 1)?.page).toBe(1);
    expect(pageOf(strip, 0)).toBeUndefined();
    expect(pageOf(strip, 2)).toBeUndefined();
  });
});

describe('a height on a page, and in the strip', () => {
  const strip = stripOf([A4, LANDSCAPE, A4]);

  it('go over into each other', () => {
    for (const [page, y] of [[0, 0], [0, 842], [1, 300], [2, 41.5]] as const) {
      const there = onPaper(strip, heightOf(strip, page, y));
      expect(there.page).toBe(page);
      expect(there.y).toBeCloseTo(y);
    }
  });

  it('between two pages is on the nearer one, at its edge', () => {
    const [first, second] = strip.pages;
    const gap = second!.rect.y - 842;
    expect(onPaper(strip, 842 + gap * 0.4)).toEqual({ page: 0, y: 842 });
    expect(onPaper(strip, 842 + gap * 0.6)).toEqual({ page: 1, y: 0 });
    expect(nearestPage(strip, 842 + gap * 0.4)).toBe(first);
  });

  it('before the first page and past the last one is on those', () => {
    expect(onPaper(strip, -50)).toEqual({ page: 0, y: 0 });
    expect(onPaper(strip, 1e6)).toEqual({ page: 2, y: 842 });
  });

  it('can be told from the top of a page it is not on', () => {
    const { rect } = strip.pages[2]!;
    expect(offTop(strip.pages[2]!, rect.y - 20)).toBeCloseTo(-20);
    // In the points of that page, of which there are more to the width.
    expect(offTop(strip.pages[1]!, strip.pages[1]!.rect.y + 595)).toBeCloseTo(842);
  });

  it('is found among hundreds of pages', () => {
    const long = stripOf(many(330));
    for (const page of [0, 1, 164, 328, 329]) expect(onPaper(long, heightOf(long, page, 421)).page).toBe(page);
  });
});

describe('pagesIn: the pages between two heights', () => {
  const strip = stripOf(many(5));
  const numbers = (from: number, to: number) => pagesIn(strip, from, to).map(({ page }) => page);

  it('are those any part of is there', () => {
    expect(numbers(10, 400)).toEqual([0]);
    expect(numbers(800, 900)).toEqual([0, 1]);
    expect(numbers(-500, 1e5)).toEqual([0, 1, 2, 3, 4]);
  });

  it('are none in the space between two of them, and none outside', () => {
    expect(numbers(843, 845)).toEqual([]);
    expect(numbers(-90, -10)).toEqual([]);
  });
});

describe('viewOfPage, viewOfStrip', () => {
  it('lay a page where the strip has it', () => {
    const strip = stripOf([A4, LANDSCAPE, A4]);
    const view: ViewTransform = { scale: 1.3, tx: 12, ty: -900 };
    const on = strip.pages[1]!;
    const own = viewOfPage(view, on);
    // The upper right corner of the page.
    expect(842 * own.scale + own.tx).toBeCloseTo((on.rect.x + on.rect.width) * view.scale + view.tx);
    expect(own.ty).toBeCloseTo(on.rect.y * view.scale + view.ty);
    const back = viewOfStrip(own, on);
    expect(back.scale).toBeCloseTo(view.scale);
    expect(back.tx).toBeCloseTo(view.tx);
    expect(back.ty).toBeCloseTo(view.ty);
  });
});

/** How far down the pane the top of a page is. */
const topOf = (strip: ReturnType<typeof stripOf>, view: ViewTransform, page: number) => strip.pages[page]!.rect.y * view.scale + view.ty;

describe('arriveAtPage: a page gone to by its number', () => {
  const strip = stripOf(many(6));
  const start = fitWidthTransform(strip.extent, pane);

  it('has its top at the top of the pane, and is as large as before', () => {
    const view = arriveAtPage({ ...start, scale: 1.4, tx: -60 }, strip, 3, pane, 'start');
    expect(view.scale).toBe(1.4);
    expect(view.tx).toBe(-60);
    expect(topOf(strip, view, 3)).toBeCloseTo(8);
  });

  it('for the end of it, has its bottom at the bottom of the pane', () => {
    const view = arriveAtPage(start, strip, 5, pane, 'end');
    expect(topOf(strip, view, 5) + 842 * view.scale).toBeCloseTo(pane.height - 8);
  });

  it('leaves no empty space under the last page', () => {
    const slides = stripOf(many(6, SLIDE));
    const at = fitWidthTransform(slides.extent, pane);
    const view = arriveAtPage(at, slides, 5, pane, 'start');
    expect(topOf(slides, view, 5) + slides.pages[5]!.rect.height * view.scale).toBeCloseTo(pane.height - 8);
    // Of a page in the middle of the file, the top all the same, however low it is.
    expect(topOf(slides, arriveAtPage(at, slides, 2, pane, 'start'), 2)).toBeCloseTo(8);
  });
});

describe('allOfPage: a page that is to be in sight, all of it', () => {
  const slides = stripOf(many(6, SLIDE));
  const start = fitWidthTransform(slides.extent, pane);
  const height = slides.pages[2]!.rect.height * start.scale;
  const at = (top: number, scale = 1) => {
    const view = { ...start, scale: start.scale * scale };
    return { ...view, ty: top - slides.pages[2]!.rect.y * view.scale };
  };
  const top = (view: ViewTransform) => topOf(slides, allOfPage(view, slides.pages[2]!, pane), 2);

  it('stays where it is while it is', () => {
    expect(allOfPage(at(120), slides.pages[2]!, pane)).toEqual({ ...at(120), ty: expect.closeTo(at(120).ty) });
  });

  it('is moved no further than it takes', () => {
    expect(top(at(-60))).toBeCloseTo(8);
    expect(top(at(500))).toBeCloseTo(pane.height - 8 - height);
  });

  it('is there from its top where there is no room for all of it', () => {
    expect(top(at(-200, 3))).toBeCloseTo(8);
    expect(top(at(90, 3))).toBeCloseTo(8);
  });
});

describe('pageInView: the page the number over the pages is of', () => {
  const strip = stripOf(many(6));
  const start = fitWidthTransform(strip.extent, pane);

  it('is the one there is most of on the screen', () => {
    const at = (view: ViewTransform) => pageInView(view, strip, pane, null);
    expect(at(start)).toBe(0);
    expect(at({ ...start, ty: start.ty - 400 })).toBe(0);
    expect(at({ ...start, ty: start.ty - 600 })).toBe(1);
  });

  it('is one of them where the screen shows nothing but the space between two', () => {
    const { rect } = strip.pages[2]!;
    const view = { scale: 40, tx: 0, ty: -(rect.y + rect.height + 1) * 40 };
    expect(pageInView(view, strip, { width: 600, height: 200 }, null)).toBe(2);
  });

  describe('where several are in sight', () => {
    const slides = stripOf(many(6, SLIDE));
    const tall = { ...pane, height: 900 };
    const first = fitWidthTransform(slides.extent, tall);
    const of = (view: ViewTransform, asked: number | null = null) => pageInView(view, slides, tall, asked);
    const from = (page: number) => arriveAtPage(first, slides, page, tall, 'start');

    it('is the topmost of those that are there with all of it: a file that comes along to a page says the same as the one turned to it', () => {
      expect(of(from(2))).toBe(2);
      expect(of(from(2), 2)).toBe(2);
      expect(of({ ...from(2), ty: from(2).ty - 30 })).toBe(3);
    });

    it('is the one asked for, as long as it is there: also where it cannot come to the top', () => {
      expect(of(from(4), 4)).toBe(4);
      expect(of(from(5), 4)).toBe(4);
      expect(of(from(5), 5)).toBe(5);
      expect(of(first, 5)).toBe(0);
    });

    it('is the last one at the very end', () => {
      expect(of(first)).toBe(0);
      expect(of(from(5))).toBe(5);
    });

    it('is the first one where the screen shows all there is', () => {
      const two = stripOf(many(2, SLIDE));
      expect(pageInView(fitWidthTransform(two.extent, tall), two, tall, null)).toBe(0);
    });
  });
});

describe('drawOrder: which page is drawn first', () => {
  const strip = stripOf(many(9));
  const top = (page: number) => strip.pages[page]!.rect.y;

  it('is the one there is most of to see, then what comes next the way it goes, then what is behind', () => {
    // The end of page 3, most of page 4.
    const seen = { from: top(3) + 700, to: top(4) + 600 };
    expect(drawOrder(strip, seen, [2, 3, 4, 5], 1)).toEqual([4, 3, 5, 2]);
    expect(drawOrder(strip, seen, [2, 3, 4, 5], -1)).toEqual([4, 3, 2, 5]);
  });

  it('goes from near to far', () => {
    expect(drawOrder(strip, { from: top(4) + 100, to: top(4) + 500 }, [2, 3, 4, 5, 6], 1)).toEqual([4, 5, 6, 3, 2]);
  });
});

describe('pagesNear: the pages that are to be there', () => {
  const strip = stripOf(many(300));
  const view = arriveAtPage(fitWidthTransform(strip.extent, pane), strip, 150, pane, 'start');
  const near = (beyond: number) => pagesNear(strip, view, pane, beyond).map(({ page }) => page);

  it('are those in sight, and those a little further on and back; never all of a long file', () => {
    expect(near(0)).toEqual([150]);
    expect(near(pane.height)).toEqual([149, 150, 151]);
    expect(near(2 * pane.height)).toEqual([148, 149, 150, 151, 152]);
  });
});

describe('drawScale: how large a page is drawn, once for all of it', () => {
  it('is as it is shown, to the pixel, at the width of the pane and below', () => {
    expect(drawScale(A4, 1.2, 1.2, 2)).toBe(2.4);
    expect(drawScale(A4, 1.2, 0.9, 2)).toBe(1.8);
  });

  it('is not larger where it is shown larger: what is in sight is then drawn by itself', () => {
    expect(drawScale(A4, 1.2, 6, 1)).toBe(1.2);
  });

  it('is no less than half of the width of the pane, for the way back from far away', () => {
    expect(drawScale(A4, 1.2, 0.1, 1)).toBe(0.6);
  });

  it('has a limit, for a large screen', () => {
    expect(drawScale(A4, 4, 4, 2) * A4.height).toBeCloseTo(4096);
    expect(drawScale(LANDSCAPE, 4, 4, 2) * LANDSCAPE.width).toBeCloseTo(4096);
  });
});

describe('goesAlong: how the other file comes to where the one that is moved is', () => {
  const HEIGHT = 700;
  const on = (way: number, by: number, gliding = false, toEnd = false) => goesAlong(way, { by, toEnd }, HEIGHT, { gliding, continuous: true });
  const paged = (way: number, by: number, gliding = false, toEnd = false) => goesAlong(way, { by, toEnd }, HEIGHT, { gliding, continuous: false });

  it('moves with it, step by step', () => {
    for (const go of [on, paged]) {
      expect(go(-100, -100)).toBe('at once');
      expect(go(-130, -100)).toBe('at once');
      expect(go(40, 60)).toBe('at once');
    }
  });

  it('is seen to go where it has further to go', () => {
    for (const go of [on, paged]) {
      expect(go(-400, -100)).toBe('glides');
      expect(go(500, -100)).toBe('glides');
    }
  });

  it('goes on gliding, to the new place, while it is on its way', () => {
    for (const go of [on, paged]) expect(go(-100, -100, true)).toBe('glides');
  });

  it('never goes back for as little as part of a screen: it waits', () => {
    for (const go of [on, paged]) {
      expect(go(200, -100)).toBe('waits');
      expect(go(-200, 100)).toBe('waits');
      expect(go(HEIGHT / 2 + 1, -100)).toBe('glides');
    }
  });

  it('does not wait at the end of the file: nothing more comes up to it there', () => {
    for (const go of [on, paged]) {
      expect(go(-300, 100, false, true)).toBe('glides');
      expect(go(20, -100, false, true)).toBe('glides');
    }
  });

  it('is there at once where the other one went to a page at once, and where it is far', () => {
    expect(on(-900, 0)).toBe('at once');
    expect(on(-3 * HEIGHT, -100)).toBe('at once');
    // A page alone: it glides on the page, as it always did.
    expect(paged(-600, 0)).toBe('glides');
    expect(paged(-3 * HEIGHT, -100)).toBe('glides');
  });
});
