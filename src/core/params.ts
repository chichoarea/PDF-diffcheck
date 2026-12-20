// Every tolerance the pipeline uses. There is no settings page: these fixed
// defaults are what runs, and they are written into the Report JSON.

export interface PairingParams {
  /**
   * Two pages are the same sheet only if they share at least this much of
   * what is on them (0…1). Below it each stands alone: taken out, or put in.
   */
  minSimilarity: number;
}

export interface NormalizeParams {
  /**
   * Runs on one baseline, of one size, no further apart than this (in units
   * of the text size) are one text: software often places every character,
   * or every few, on its own.
   */
  mergeGap: number;
  /** A gap wider than this (same units) between two such runs is a space. */
  spaceGap: number;
  /** One baseline: no further apart across it than this (same units). */
  lineTolerance: number;
}

export interface AlignParams {
  /** Fewer unique-text anchors than this: do not estimate, use the identity. */
  minAnchors: number;
  /** An anchor agrees with a transform if it lands within this many points. */
  inlierTolerance: number;
  /** Share of anchors that must agree before a transform is accepted outright. */
  minInlierShare: number;
  /**
   * Where no transform explains that many (part of the page was pushed apart,
   * a table gained a row), the one that explains the most is still used if at
   * least this many anchors agree with it…
   */
  minPartAnchors: number;
  /** …and at least this share of all anchors. */
  minPartShare: number;
  /**
   * Registering the lines (see registration): an old line end and a new one
   * no further apart than this (points) under the text's alignment are taken
   * to be the same end…
   */
  registerRadius: number;
  /** …and one that lands within this of its partner is in place. */
  registerExact: number;
  /** Fewer line ends than this: the text's alignment is kept as it is. */
  registerMinPoints: number;
}

export interface TextDiffParams {
  /** Same place: baseline starts no further apart than this (points). */
  positionTolerance: number;
  /** Same size: relative difference no larger than this. */
  sizeTolerance: number;
  /** Same direction: difference no larger than this (degrees). */
  angleTolerance: number;
  /** "Replaced in place" needs the boxes to share this much of the smaller one. */
  changeOverlap: number;
  /**
   * Extra cost (points) of reading a pair as "content changed" rather than
   * "moved". Kept small on purpose: when both readings are possible, the one
   * that stays visible in the list wins over the one that is hidden.
   */
  changePenalty: number;
  /**
   * At least this many labels that all went the same way are a block that
   * moved as one (a table row pushed down, a detail put elsewhere): they are
   * paired with themselves before anything is read as replaced in place.
   */
  minBlock: number;
  /** Largest matching problem solved exactly before distant moves are gated. */
  maxComponent: number;
}

export interface VisibilityParams {
  /** A fill at least this opaque hides what was painted before it. */
  opaqueAlpha: number;
  /** Curves in outlines are followed to within this distance (points). */
  flatness: number;
  /** What is left of a line after clipping counts from this length (points). */
  minLength: number;
  /**
   * A filled rectangle no thicker than this (points) is a line of that width:
   * office software draws table rules that way.
   */
  maxRuleWidth: number;
}

export interface StrokeParams {
  /** Same place: every defining point no further apart than this (points). */
  positionTolerance: number;
  /** Same style: line widths differ by no more than this (points). */
  widthTolerance: number;
  /** Pieces are collinear if their ends stay this close to the common line. */
  lineTolerance: number;
  /** Collinear pieces closer than this along the line are one line. */
  joinTolerance: number;
  /** Lines shorter than this are not compared (points). */
  minLength: number;
  /**
   * A line that shares at least this much of the shorter one with a line in
   * the other version is read as changed in place, never as moved.
   */
  changeOverlap: number;
  /**
   * Strokes no further apart than this (points) touch. A stroke counts as
   * "moved only" just when everything it touches moved by the same amount.
   */
  touchDistance: number;
  /**
   * Changes of one kind no further apart than this (points) are listed as
   * one item.
   */
  groupDistance: number;
  /** Largest matching problem solved exactly before distant moves are gated. */
  maxComponent: number;
}

export interface PixelParams {
  /** pixelmatch: how different two colours must be to count (0…1). */
  threshold: number;
  /** pixelmatch: count anti-aliased pixels as differences too. */
  includeAA: boolean;
}

export interface ResidualParams {
  /** Pages are compared at this many pixels per point (2 = 144 dpi)… */
  scale: number;
  /** …or less, so that one page stays within this many pixels. */
  maxPixels: number;
  /**
   * A differing pixel is let go if each version has matching ink within this
   * many pixels in the other: the same thing drawn a fraction of a pixel away.
   */
  shiftTolerance: number;
  /**
   * A difference within this distance (points) of something a reported change
   * added, removed or moved is explained by that change.
   */
  explainMargin: number;
  /** Unexplained pixels closer than about this (points) form one region. */
  regionGap: number;
  /** Regions with fewer unexplained pixels than this are dropped as noise. */
  minPixels: number;
  /**
   * A page lists no more regions than this. Where it has more (a scanned
   * page that differs everywhere), the nearest are joined into areas, the
   * distance doubled each time, until no more are left than this.
   */
  maxRegions: number;
}

/** The flowing-text comparison (reports, contracts, manuals). */
export interface FlowParams {
  furniture: {
    /** Headers and footers are looked for in this share of the page's height, at its top and bottom. */
    band: number;
    /** The same place on another page: no further from the page's edge than this (points). */
    yTolerance: number;
    /** A line is a header or footer if it stands at its place on at least this many pages… */
    minPages: number;
    /**
     * …two of which are no further apart than this. A chapter's heading at the
     * top of its first page comes back too, but chapters later.
     */
    maxPageGap: number;
    /** Runs on one line further apart than this (in units of the text size) are separate lines. */
    splitGap: number;
    /**
     * A number that differs from page to page in a header or footer counts
     * the pages (rises as much as the page does) or stays for pages at a
     * time, at this share of the steps from one page to the next at least.
     * Less, and the lines are no header: headings and footnotes that happen
     * to stand at the same height ("Article 12", "Article 18"). Taken for a
     * header, text leaves the comparison and its numbers are not looked at,
     * so the bar is high.
     */
    steadySteps: number;
    /**
     * Two headers (or footers) stand on one line if their tops (bottoms) are
     * no further apart than this many line heights: the parts of one line,
     * and a header before and after it changed. Further, and what is in the
     * other file came in addition ("▼B" under the new header of a
     * consolidated act is not what the old header became).
     */
    lineReach: number;
  };
  stream: {
    /** One line: no further apart across it than this (in units of the text size). */
    lineTolerance: number;
    /** A gap wider than this (same units) between two runs on a line is a space. */
    spaceGap: number;
    /** A gap wider than this (same units) on one line parts two cells of a table. */
    cellGap: number;
    /** Lines further apart than this (same units) are not one paragraph. */
    blockGap: number;
    /** Nor are lines whose text sizes differ by more than this share. */
    sizeChange: number;
    /**
     * A line ended before its time if the first word of the next would have
     * fitted after it with this much room left over (same units)…
     */
    fitSlack: number;
    /**
     * …going by how far the lines around it reach: this many lines before
     * and after it, of those that stand above or below it.
     */
    reachLines: number;
    /**
     * A smaller run right after another, at its height, belongs to its line
     * (a raised or lowered figure) if it starts no further from it than this
     * (same units).
     */
    inlineGap: number;
  };
  tokens: {
    /** The locale words are told apart by (Intl.Segmenter), fixed so that results do not depend on the machine. */
    locale: string;
  };
  diff: {
    /** Runs of this many words that occur once in each file fix where the two agree. */
    anchorLength: number;
    /** Stretches shorter than this many words are compared directly. */
    minAnchorSpan: number;
    /**
     * A stretch between two such runs is given up on if it takes more than
     * this many insertions and deletions: it is then reported as replaced.
     */
    maxEditLength: number;
    /** The whole comparison fails if it takes longer than this (milliseconds). */
    timeLimitMs: number;
  };
  moves: {
    /** Text taken out in one place and put in at another is a move only from this many words… */
    minTokens: number;
    /**
     * …and this length, in widths of a Japanese character (a Latin letter is
     * about half of one). Anything shorter turns up twice by chance: a cell
     * of a table, a caption.
     */
    minWidth: number;
    /**
     * A sentence that was changed a little on the way is still the one that
     * moved if this share of the words of the two is the same…
     */
    minAlike: number;
    /**
     * …and it is at least this long (same widths as above): short sentences
     * are alike by chance (「特記がなければ、7mm以下とする。」).
     */
    minAlikeWidth: number;
    /**
     * Part of a sentence, taken out in one place and put in at another letter
     * for letter, is a move from this length (same widths as above; also
     * `minTokens` words): a sentence cut by a figure, set on the other side of it…
     */
    minPieceWidth: number;
    /**
     * …no more pages away than this: from where it would stand in the new file
     * to where it is. Further off, the same words are more likely another
     * sentence that happens to say them.
     */
    pieceReach: number;
  };
  sentences: {
    /**
     * A sentence that changed in this many places or more is reported as a
     * whole: the places one by one are no longer something to read.
     */
    wholeFrom: number;
    /** …cut off after this many characters. */
    maxLength: number;
    /**
     * Two sentences whose words were paired are one sentence changed only if
     * at least this share of the words of one of them stayed. Less (and more
     * than one word), and what they share (「the」, 「of」, a number) is there by
     * chance: the one was put in place of the other.
     */
    minKept: number;
  };
}

/**
 * What the notes beside the list say, and when: that the other way of
 * comparing may suit the files better, that pages were not compared, that the
 * files may have been dropped the wrong way round. Nothing is compared
 * differently for them.
 */
export interface SuggestParams {
  /** Flowing text: the pages are drawings if half of them have this many lines or more. */
  drawingStrokes: number;
  /** Page by page: the pages are text if half of them have no more lines than this… */
  documentStrokes: number;
  /**
   * …and the text was broken into lines differently or pushed on to other
   * pages: at least this many of the old texts that changed or are gone
   * stand in the new text all the same, across the ends of its lines or on
   * the page before or after (on one page, or in all of the file)…
   */
  reflowLines: number;
  /**
   * …and they are at least this share of those texts. Prices of a form, each
   * changed where it stands, are not in the new text: none.
   */
  reflowShare: number;
  /** A text shorter than this (characters) stands in any text by chance: not counted. */
  reflowLength: number;
  /**
   * The old file says it was made or last changed more than this much later
   * than the new one (milliseconds): the two may have been dropped the wrong
   * way round. Files exported in one go are seconds apart, in either order.
   */
  swappedAfter: number;
  /**
   * Flowing text: the pages are pictures if this share of the pages of a file
   * or more have no text to compare (scanned, or the text drawn as shapes).
   */
  textlessShare: number;
  /**
   * Page by page: a page that has no text, against one that has, has its text
   * drawn as shapes if it has more lines than the other by at least this
   * many, and by at least as many as the other has texts. A page that became
   * a picture has fewer lines; a slide that only got a text box, none more.
   */
  outlinedStrokes: number;
  /**
   * Page by page: a page that has no text, against one that has, is a picture
   * of its text where pictures cover this share of it or more, and less of
   * the other one (see picturedPages).
   */
  picturedShare: number;
}

/**
 * Tables drawn with rules (see tables/grid.ts). In flowing text, a table
 * found in both files is compared cell by cell instead of as text.
 */
export interface TableParams {
  /** A rule is a line no further off level (or plumb) than this from end to end (points)… */
  straight: number;
  /** …and at least this long (points). */
  minRule: number;
  /**
   * Rules on one line with gaps no wider than this are one, and so are rules
   * side by side this close: a table drawn cell by cell, a double rule
   * (points). Also how far a rule may stop short of another and still meet it.
   */
  join: number;
  /** Rules closer than this part nothing: no row or column of a table is narrower (points). */
  minCell: number;
  /**
   * A level line no further than this (in units of the text's size) from the
   * bottom of a piece of text, and about as wide, underlines it: no rule.
   */
  underline: number;
  /** Two places of a grid are parted where rules cover at least this share of the side between them. */
  cover: number;
  /** Text in a table is on one line if the middles are no further apart than this (in units of its size)… */
  lineTolerance: number;
  /** …and one word if there is no more room between than this (same units): an m and the raised 2 after it. */
  spaceGap: number;
  /**
   * Lines of a row with no rule under them stand side by side, not one under
   * the other, where one reaches this far (same units) down into the next: a
   * name on two lines with its figures between them, a heading in the middle
   * of a cell beside two lines of another.
   */
  overlap: number;
  /**
   * The text of cells on a line goes on to the next line, not a row of its
   * own, where it fills them: has no more room left than this (same units).
   */
  wrapRoom: number;
  /** A table has at least this many rows… */
  minRows: number;
  /** …and columns. */
  minColumns: number;
  /** A cell has no more lines of text than this: rules round more frame a page or a column of text. */
  maxCellLines: number;
  /** Rules that make no more cells than this, over more than half the page, frame it: no table. */
  frameCells: number;
  /** The title of a table is the line right above it, no further off than this (in units of its size). */
  captionGap: number;
  /**
   * A table right of another, no further off than this (points), over this
   * share of the rows of the taller at least, and with figures where its names
   * would be, goes on with the rows of the one on its left: 3 months beside 12.
   */
  besideGap: number;
  besideShare: number;
  /**
   * A table of one file is a table of the other if this share of their names
   * (of rows and columns), or of their cells, is the same at least; and so
   * is a row of one a row of the other, by their cells, where their names do
   * not say (no names, or a row more on one side), and a column likewise.
   */
  pairShare: number;
  /** A page with more lines than this is a drawing: no tables are looked for on it. */
  maxRules: number;
}

/** Page by page: the same change at the same place on several pages is one item (see repeats.ts). */
export interface RepeatParams {
  /** How far (points) each edge of its box on one page may be from where it is on the first. */
  tolerance: number;
  /** On how many pages at least: on fewer, the same words changed at the same place may be by chance. */
  minPages: number;
}

export interface PipelineParams {
  pagePairing: 'by-content';
  pairing: PairingParams;
  normalize: NormalizeParams;
  align: AlignParams;
  text: TextDiffParams;
  visibility: VisibilityParams;
  strokes: StrokeParams;
  pixel: PixelParams;
  residual: ResidualParams;
  flow: FlowParams;
  tables: TableParams;
  suggest: SuggestParams;
  repeat: RepeatParams;
}

export const DEFAULT_PARAMS: PipelineParams = {
  pagePairing: 'by-content',
  pairing: {
    minSimilarity: 0.2,
  },
  normalize: {
    mergeGap: 0.6,
    spaceGap: 0.2,
    lineTolerance: 0.1,
  },
  align: {
    minAnchors: 3,
    inlierTolerance: 0.5,
    minInlierShare: 0.5,
    minPartAnchors: 4,
    minPartShare: 0.15,
    registerRadius: 1.5,
    registerExact: 0.1,
    registerMinPoints: 12,
  },
  text: {
    positionTolerance: 0.5,
    sizeTolerance: 0.02,
    angleTolerance: 0.5,
    changeOverlap: 0.5,
    changePenalty: 1,
    minBlock: 2,
    maxComponent: 600,
  },
  visibility: {
    opaqueAlpha: 0.99,
    flatness: 0.05,
    minLength: 0.05,
    maxRuleWidth: 3,
  },
  strokes: {
    positionTolerance: 0.25,
    widthTolerance: 0.05,
    lineTolerance: 0.02,
    joinTolerance: 0.02,
    minLength: 0.05,
    changeOverlap: 0.5,
    touchDistance: 0.5,
    groupDistance: 3,
    maxComponent: 600,
  },
  pixel: {
    threshold: 0.1,
    includeAA: false,
  },
  residual: {
    scale: 2,
    maxPixels: 24_000_000,
    shiftTolerance: 1,
    explainMargin: 1.5,
    regionGap: 6,
    minPixels: 4,
    maxRegions: 10,
  },  flow: {
    furniture: {
      band: 0.1,
      yTolerance: 1.5,
      minPages: 2,
      maxPageGap: 2,
      splitGap: 3,
      steadySteps: 2 / 3,
      lineReach: 1,
    },
    stream: {
      lineTolerance: 0.3,
      spaceGap: 0.2,
      cellGap: 2,
      blockGap: 2.2,
      sizeChange: 0.1,
      fitSlack: 1.5,
      reachLines: 3,
      inlineGap: 0.5,
    },
    tokens: {
      locale: 'en',
    },
    diff: {
      anchorLength: 4,
      minAnchorSpan: 32,
      maxEditLength: 4000,
      timeLimitMs: 120_000,
    },
    moves: {
      minTokens: 5,
      minWidth: 15,
      minAlike: 0.8,
      minAlikeWidth: 30,
      minPieceWidth: 20,
      pieceReach: 1,
    },
    sentences: {
      wholeFrom: 3,
      maxLength: 400,
      minKept: 0.33,
    },
  },
  tables: {
    straight: 1,
    minRule: 3,
    join: 2,
    minCell: 4,
    underline: 0.3,
    cover: 0.5,
    lineTolerance: 0.4,
    spaceGap: 0.2,
    overlap: 0.25,
    wrapRoom: 2,
    minRows: 2,
    minColumns: 2,
    maxCellLines: 10,
    frameCells: 4,
    captionGap: 2,
    besideGap: 24,
    besideShare: 0.8,
    pairShare: 0.5,
    maxRules: 3000,
  },
  suggest: {
    drawingStrokes: 100,
    documentStrokes: 20,
    reflowLines: 10,
    reflowShare: 0.5,
    reflowLength: 8,
    swappedAfter: 24 * 60 * 60 * 1000,
    textlessShare: 0.5,
    outlinedStrokes: 20,
    picturedShare: 0.5,
  },
  repeat: {
    tolerance: 2,
    minPages: 3,
  },
};
