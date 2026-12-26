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
  /** …and one that lands within this of its partner is in place… */
  registerExact: number;
  /** …or, this near, where it was to the last digit a file gives. */
  registerSame: number;
  /** Fewer line ends than this: the text's alignment is kept as it is. */
  registerMinPoints: number;
  /**
   * Where the labels speak for a scale per direction, the two differ by no more
   * than this share: past it, the rows of a page were set further apart.
   */
  registerStretch: number;
  /**
   * A figure that lies elsewhere than the sheet does (see apart): so many lines
   * of it are the same on both sheets…
   */
  figureLines: number;
  /** …both ends no further off than this (points) under its own registration… */
  figureExact: number;
  /** …which are at least this share of all lines in its place, on either sheet… */
  figureShare: number;
  /** …at least so many going another way than the rest: the rules of a table all go one way, and dashed ones are many… */
  figureOther: number;
  /** …all of them in one piece, nothing further than this (points) from the rest: what is strewn over a sheet is no figure… */
  figureGap: number;
  /** …and it is no smaller than this (points): a figure, not a letter drawn as lines. */
  figureSize: number;
  /** It was made no larger or smaller than so many times. */
  figureScale: number;
  /** What is no further from its ink than this (points) can be of it. */
  figureReach: number;
  /** How finely the sheet is divided among its figures (points). */
  figureCell: number;
}

export interface TextDiffParams {
  /** Same place: baseline starts no further apart than this (points). */
  positionTolerance: number;
  /**
   * Same size: relative difference no larger than this. Letters of 8.2 and of
   * 8.5 points look the same on a sheet; a list plotted anew has all of its
   * letters so, as the room for it comes out.
   */
  sizeTolerance: number;
  /** Same direction: difference no larger than this (degrees). */
  angleTolerance: number;
  /** "Replaced in place" needs the boxes to share this much of the smaller one. */
  changeOverlap: number;
  /**
   * …and a text with nothing in common with the one it lies on to be set where
   * that was: on its line, and beginning, ending or with its middle at the same
   * point, no further off than this (of the text size).
   */
  setTolerance: number;
  /**
   * The figures of a row of dimensions lie a little further along once a wall
   * between two of them was moved. One is read as replaced by the next one on
   * its line up to a gap of this many times the text size.
   */
  rowGap: number;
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
  /**
   * A fill is a sheet laid over all that was written before, if it covers at
   * least this share of it; and what is written on it is the same again, if at
   * least this share of what it covers is drawn once more over it (see
   * redrawn.ts).
   */
  sheetShare: number;
  /** A text is drawn once more if at least this share of its characters is: where a view cuts it off, not all are. */
  redrawnShare: number;
  /** …each no further out of its place than this, in units of the text's size. */
  redrawnReach: number;
  /**
   * Text that is not painted says what the letters drawn in its place are, if
   * at least this share of the ones on its page have letters (see lettering.ts).
   */
  letteredShare: number;
  /** Its letters are no further out of its place than this, in units of its size: programs do not put it exactly there. */
  letteredReach: number;
  /** Letters are drawn alike if no end of a line is further off than this (points), nor than a twentieth of their size. */
  letteredTolerance: number;
}

export interface StrokeParams {
  /** Same place: every defining point no further apart than this (points). */
  positionTolerance: number;
  /**
   * Same style: line widths differ by no more than this (points): a dot of a
   * printer with 1200 to the inch, and half of what is between two pens.
   */
  widthTolerance: number;
  /**
   * Same colour: no further apart than this as they look (CIEDE2000). Black
   * put out as a near black is black; a grey and a lighter grey are two.
   */
  colorTolerance: number;
  /**
   * What shows on the sheet (points). A line drawn in the other version
   * along it no further off than this, or under the ink of lines that cross
   * it, is not a change, so long as less than this much of it is left bare:
   * a line cut where others cross it, a piece at a corner, a line a fraction
   * of a point off.
   */
  visibleTolerance: number;
  /** Pieces are collinear if their ends stay this close to the common line. */
  lineTolerance: number;
  /** Collinear pieces closer than this along the line are one line. */
  joinTolerance: number;
  /**
   * So are those no further apart than this (points) where the lines that
   * cross there fill the gap: a rule that is cut at every crossing.
   */
  crossGap: number;
  /** Lines shorter than this are not compared (points). */
  minLength: number;
  /**
   * The dashes of a line drawn dash by dash are at least this long (points):
   * shorter pieces are what the letters and curves of a drawing are made of…
   */
  dashLength: number;
  /** …no further apart than this (points)… */
  dashGap: number;
  /** …no further off the line than this (a printer driver puts every end on one of its dots)… */
  dashStraight: number;
  /** …and are evenly apart, and of one length, give or take this (points). */
  dashEven: number;
  /**
   * The dashes of an arc follow one another along a curve that turns by no
   * more than this (degrees) from one of its strokes to the next, and from a
   * dash to the middle of the gap after it.
   */
  dashTurn: number;
  /**
   * A sheet was put out with other pens if at least this many of the lines
   * that are where they were have another width…
   */
  penLines: number;
  /** …and at least this share of them; dashed otherwise, likewise: this many… */
  penDashed: number;
  /** …and this share of the dashed ones. */
  penShare: number;
  /**
   * One pen of a sheet was put out otherwise if as many lines of one width
   * (penLines) are all of another one now that is no further off than this
   * (points): what comes out as so many dots of a printer at one scale or in
   * one driver is a dot more in another (300 dpi: 0.24).
   */
  penDot: number;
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
   * A mark is one thing: strokes that touch each other and moved together,
   * at most this many of them… Where one of them touches what stayed, none of
   * them is "moved only".
   */
  markLines: number;
  /** …or within a box no larger than this (points): a dot is filled in with many. */
  markSize: number;
  /**
   * A line that stops for a text and goes on after it does so within this many
   * times the size of the text around it. AutoCAD's background of a text goes
   * half its height beyond it, if nothing else is set.
   */
  textGap: number;
  /**
   * Changes of one kind no further apart than this (points) are listed as
   * one item…
   */
  groupDistance: number;
  /**
   * …and so are lines side by side that are part of no figure: no further apart
   * than this share of the length of the shorter one…
   */
  besideShare: number;
  /** …and than this (points): rafters 455 mm apart at 1:50 are 26. */
  besideGap: number;
  /**
   * What was taken out and what was put in no further apart than that are one
   * item where the smaller is at least this share of the larger, from corner to
   * corner, or lies in it, both no larger than a mark (markSize)…
   */
  replacedShare: number;
  /** …and, for more than marks, both lie in a box no more than this many times as large as the larger. */
  replacedGrowth: number;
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
   * Within the box of a text that is the same but set a little otherwise
   * (wider, a fraction of a point off), the same ink as far away as its box
   * moved is let go too, up to this many pixels.
   */
  setOffReach: number;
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
    /**
     * A sentence whose words were found in several sentences of the other
     * file is one of those if they have at least this share of the words of
     * the shorter of the two in common, and the others next to none
     * (`minKept`) that this one has not.
     */
    minSame: number;
  };
  places: PlacesParams;
}

/** Which part of a page is which part of a page of the other file (see flow/places.ts). */
export interface PlacesParams {
  /**
   * Lines that both files have one after the other are one stretch as long as
   * none is further than this from its place in it (points): less than half a
   * line, so that turning from one file to the other a line stays where it is.
   */
  slack: number;
}

/**
 * Telling which way two files are to be compared from how their pages look
 * (see kind.ts). Set on public documents of each kind: drawings, slides,
 * forms, invoices, reports upright and lying, contracts, specifications,
 * sheets of notes, scans.
 */
export interface KindParams {
  /** At most this many pages of a file are looked at: its first, its last and those evenly between. */
  pages: number;
  /** Texts are one line where their feet are no further apart than this (in units of the text's size)… */
  lineFoot: number;
  /** …and one begins no further than this after the other ends (same units). */
  lineGap: number;
  /** A line is long from this many letters on: an ideograph, a kana or a syllable of Hangul is one letter, any other character half. */
  longLine: number;
  /** A page is prose if it has this many letters at least… */
  proseLetters: number;
  /** …this share of them in long lines… */
  proseLong: number;
  /** …and no more lines drawn than this: the rules of a table, not a drawing or a ruled form… */
  proseStrokes: number;
  /**
   * …and pictures over no more than this share of it. A manual of screenshots and a slide of sentences
   * over a map read as prose, and what changes in them is as often the picture; a scan under its
   * recognized text is nothing but one.
   */
  prosePicture: number;
  /** A page with fewer letters than a page of prose and no more lines drawn than this tells nothing (a cover, the signatures)… */
  thinStrokes: number;
  /** …unless pictures cover this share of it. */
  picture: number;
  /**
   * The files are flowing text if this share of the pages looked at are prose, in each of them: four in five.
   * With three in five, a notice followed by its slides and a newsletter set in boxes were taken for documents.
   */
  flowShare: number;
  /** …and at least so many of them: a flyer or a form with its small print is a page or two of prose as well. */
  flowPages: number;
  /** They are surely laid out if no more than this share of the pages are prose, in each of them. In between it is not known, and they are compared page by page. */
  fixedShare: number;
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
   * …and the text was pushed on to other pages or broken into lines
   * differently: at least this many letters of the old text that changed or
   * is gone stand in the new text all the same, on the page before or after
   * or across the ends of its lines (on one page, or in all of the file)…
   */
  reflowLetters: number;
  /**
   * …and they are at least this share of those letters. Prices of a form,
   * each changed where it stands, are not in the new text: none.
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
  /** The second line of a heading over rows is no further below its first than this share of how far the lines of the rows are apart. */
  closeLine: number;
  /** A table has at least this many rows… */
  minRows: number;
  /** …and columns. */
  minColumns: number;
  /**
   * A cell with more lines of text than this, over more than this share of
   * its table: rules that frame a page or a column of text, not a table.
   */
  maxCellLines: number;
  columnShare: number;
  /** Rules that make no more cells than this, over more than half the page, frame it: no table. */
  frameCells: number;
  /** A sheet of a drawing: a cell that takes up this share of it is the drawing itself, and the rules round it a frame. */
  drawingShare: number;
  /** A sheet of a drawing: rules that run along this share of its width or height are its frame's. */
  frameShare: number;
  /**
   * A sheet of a drawing: below a rule that no other goes through another
   * table begins, if less than this share of the columns there are those
   * above it; one of the two at least goes on with its columns over so many
   * rows (those of a form are divided each in its own way).
   */
  columnsShare: number;
  listRows: number;
  /** A sheet of a drawing: a strip no higher than this share of it, between two rules across it, is one title block, whatever stands in it. */
  stripShare: number;
  /** A sheet of a drawing: a grid with something drawn in more than this share of its places that hold text is of the drawing (the rooms of a plan). */
  drawnShare: number;
  /**
   * …and so is one where more than that share of them, and of those that hold
   * the names of its header, are like rooms: something is drawn in them or
   * runs through them, they give a name and an area, or they are higher than
   * their text by more than `roomHigh` and wider by more than `roomWide` (in
   * units of its size).
   */
  roomHigh: number;
  roomWide: number;
  /** Text that goes on over a rule into the next cell is cut there, if the rule stands in a space of it, or no further from one than this (in units of its size). */
  cutReach: number;
  /** The title of a table is the line right above it, no further off than this (in units of its size)… */
  captionGap: number;
  /** …with its number, which may stand this far to its left. */
  numberGap: number;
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
  /** Page by page: so many cells of a table that are only set in another type are one change of the table. */
  sameLook: number;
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

/** Page by page: where around a text its old value can stand without covering anything (see room.ts). */
export interface RoomParams {
  /** For how high a note it is asked, in units of the height of the text. */
  heights: number[];
  /** How far it is looked for, from the text on (points): nothing written there is wider. */
  reach: number;
  /**
   * What comes into its place from above or below by no more than this share
   * of its height is not in the way: a rule of the table, the empty top of
   * the next line.
   */
  brim: number;
  /** Nor is what goes beyond either end of the text by no more than this (points): the text itself. */
  touch: number;
}

/** Page by page: the notes on a sheet, compared by what they say, not by where a line of them stands (see notes/sheet.ts). */
export interface NoteParams {
  /** Texts on one line no further apart than this (in units of the text's size) are one piece of it… */
  gap: number;
  /** …and so is what stands this far after the number of a note (「注(1)」), which is often set apart, and smaller than its text, but no less than this share of its size. */
  leadGap: number;
  leadSize: number;
  /** A figure of so many letters at most, no larger than this share of the text it stands right after, is raised or lowered there: the 2 of 「N/mm²」. */
  raisedLength: number;
  raisedSize: number;
  /** One text, and one note: sizes that differ by no more than this share. */
  sizeChange: number;
  /** From one line of a note to the next: no less than this, and no more (same units). */
  minStep: number;
  maxStep: number;
  /** The lines of a note begin no further in than this from the one that begins first (same units), or where the text of an item begins. */
  indent: number;
  /** A note has a line at least this long, in widths of a Japanese character: labels over two lines are shorter. */
  minWidth: number;
  /**
   * A line that is no note is one of the notes of the other sheet if it says
   * the same as a line of them, from this length on (same widths)…
   */
  minSame: number;
  /** …or if this share of what it says is in one of them, letter by letter, from this length on. Two that are so much alike are the same one, wherever they stand. */
  alike: number;
  minAlike: number;
  /** A line by itself with a number before it is a note from this length on: 「(e) 除水器」, not 「(1) A」. */
  minNumbered: number;
  /** Two notes are the same one if they have this share of the shorter of them in common, or a few words. */
  common: number;
  /** Notes no further apart than so many letters, one over the other, are one column, which is read to its end before the next one; so is what stands as near to them. */
  column: number;
}

/** Page by page: what the place of a change is called on its sheet (see where/place.ts). */
export interface WhereParams {
  /**
   * Something is on an axis whose middle is no further off it than this share
   * of the way to the next one, or than a quarter of its own width; else it is
   * between the two, also where it touches one.
   */
  onAxis: number;
  /** What goes over several axes, and at its end this share of the way over the last of them, goes to that one. */
  overAxis: number;
  /** Beside a plan, what is no further out than this share of the distance between two axes, or than where their names stand, is told by them: as beyond the last one. */
  beyondAxes: number;
  /** A text tells a place that is no further from it than this share of the longer side of the sheet, and in the same bays or the same field. */
  near: number;
  /** …than this one where the figure, the axes or the field are told as well: from further off it only leads astray. */
  nearWithin: number;
  /** To find its figures, a sheet is looked at in so many squares along its longer side. */
  squares: number;
}

export interface MarkParams {
  /** What a mark measures, its longer side, in points: from the smallest to the largest. */
  size: [number, number];
  /** The most lines one is drawn with. */
  lines: number;
  /**
   * On the sheet a mark is drawn from so many times as large as in the legend
   * to so many: as large mostly, larger than in a small table beside the plan,
   * and hardly ever smaller. What is, is part of a trademark or of a hatching.
   */
  scale: [least: number, most: number];
  /** A line of it is where it should be if no point of it is further off than so many points, or than this share of the size of the mark. */
  off: number;
  offShare: number;
  /** It stands by itself where nothing is drawn this near to it (a share of its size); the rules of a table may be nearer. */
  clear: number;
  /** The marks of a legend stand no further apart, one below the other (points). */
  rows: number;
  /** The most letters of the words that say what a mark is: more is a text beside something. */
  words: number;
  /** The same mark is drawn at the same size, give or take this share. */
  sameSize: number;
  /** For a sheet the legends of so many others of its set are asked, and no more than so many sheets are looked at for that. */
  legends: [asked: number, looked: number];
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
  notes: NoteParams;
  kind: KindParams;
  suggest: SuggestParams;
  repeat: RepeatParams;
  room: RoomParams;
  where: WhereParams;
  marks: MarkParams;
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
    registerSame: 0.01,
    registerMinPoints: 12,
    registerStretch: 0.05,
    figureLines: 24,
    figureOther: 6,
    figureGap: 14,
    figureExact: 0.25,
    figureShare: 0.7,
    figureSize: 40,
    figureScale: 2.5,
    figureReach: 20,
    figureCell: 4,
  },
  text: {
    positionTolerance: 0.5,
    sizeTolerance: 0.05,
    angleTolerance: 0.5,
    changeOverlap: 0.5,
    setTolerance: 0.25,
    rowGap: 3,
    changePenalty: 1,
    minBlock: 2,
    maxComponent: 600,
  },
  visibility: {
    opaqueAlpha: 0.99,
    flatness: 0.05,
    minLength: 0.05,
    maxRuleWidth: 3,
    sheetShare: 0.9,
    redrawnShare: 0.5,
    redrawnReach: 0.15,
    letteredShare: 0.5,
    letteredReach: 0.35,
    letteredTolerance: 0.25,
  },
  strokes: {
    positionTolerance: 0.25,
    widthTolerance: 0.07,
    colorTolerance: 15,
    visibleTolerance: 0.5,
    lineTolerance: 0.02,
    joinTolerance: 0.02,
    crossGap: 3,
    minLength: 0.05,
    dashLength: 0.5,
    dashGap: 10,
    dashStraight: 0.2,
    dashEven: 0.25,
    dashTurn: 35,
    penLines: 20,
    penDashed: 5,
    penShare: 0.25,
    penDot: 0.25,
    changeOverlap: 0.5,
    touchDistance: 0.5,
    markLines: 24,
    markSize: 40,
    textGap: 0.5,
    groupDistance: 3,
    besideShare: 0.3,
    besideGap: 30,
    replacedShare: 0.5,
    replacedGrowth: 1.25,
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
    setOffReach: 8,
    explainMargin: 1.5,
    regionGap: 6,
    minPixels: 4,
    maxRegions: 10,
  },
  flow: {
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
      minSame: 0.5,
    },
    places: {
      slack: 4,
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
    closeLine: 0.75,
    minRows: 2,
    minColumns: 2,
    maxCellLines: 10,
    columnShare: 0.3,
    frameCells: 4,
    drawingShare: 0.3,
    frameShare: 0.8,
    columnsShare: 0.8,
    listRows: 3,
    stripShare: 0.25,
    drawnShare: 0.5,
    roomHigh: 5,
    roomWide: 2,
    cutReach: 0.2,
    captionGap: 2,
    numberGap: 3,
    besideGap: 24,
    besideShare: 0.8,
    pairShare: 0.5,
    sameLook: 3,
    maxRules: 3000,
  },
  notes: {
    gap: 1.2,
    leadGap: 5,
    leadSize: 0.7,
    raisedLength: 4,
    raisedSize: 0.85,
    sizeChange: 0.1,
    minStep: 0.7,
    maxStep: 2.4,
    indent: 5,
    minWidth: 12,
    minSame: 4,
    alike: 0.7,
    minAlike: 8,
    minNumbered: 2,
    common: 0.3,
    column: 7,
  },
  kind: {
    pages: 20,
    lineFoot: 0.4,
    lineGap: 2.5,
    longLine: 22,
    proseLetters: 100,
    proseLong: 0.2,
    proseStrokes: 150,
    prosePicture: 0.15,
    thinStrokes: 20,
    picture: 0.5,
    flowShare: 0.8,
    flowPages: 3,
    fixedShare: 0.3,
  },
  suggest: {
    drawingStrokes: 100,
    documentStrokes: 20,
    reflowLetters: 200,
    reflowShare: 0.4,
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
  room: {
    heights: [1, 1.5, 2],
    reach: 320,
    brim: 0.15,
    touch: 0.5,
  },
  where: {
    onAxis: 0.08,
    overAxis: 0.2,
    beyondAxes: 0.6,
    near: 0.05,
    nearWithin: 0.035,
    squares: 400,
  },
  marks: {
    size: [2.5, 40],
    lines: 200,
    scale: [0.6, 4],
    off: 0.35,
    offShare: 0.06,
    clear: 0.25,
    rows: 90,
    words: 120,
    sameSize: 0.1,
    legends: [4, 8],
  },
};
