import { wayText } from '../core/draft';
import { pageRuns, type Known, type SidePages, type StyleChange } from '../core/report';
import { partOf, stems, type Messages } from './ja';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** Pages of each file for a note: “old pages 2–34, new pages 3, 8, 15 and 4 more”; `all`: every one of them. */
const sides = (pages: SidePages, all = false) =>
  (['old', 'new'] as const)
    .filter((side) => pages[side].length > 0)
    .map((side) => {
      const { runs, more } = pageRuns(pages[side], all ? Infinity : 4);
      const named = runs.map(([first, last]) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)).join(', ');
      return `${side} page${pages[side].length > 1 ? 's' : ''} ${named}${more > 0 ? ` and ${more} more` : ''}`;
    })
    .join(', ');
const PARTS = [
  ['upper left', 'top', 'upper right'],
  ['left side', 'center', 'right side'],
  ['lower left', 'bottom', 'lower right'],
];
const strokes = (count: number | null) =>
  count === null ? 'Line segments' : `${count} ${count === 1 ? 'line segment' : 'line segments'}`;
/** What changed in the look of a text, from what to what: “font size 11 → 10.6 pt, rotated 90° clockwise”. */
const restyledTo = ({ size, turn }: StyleChange) =>
  [
    size && `font size ${size[0]}\u00a0→\u00a0${size[1]}\u00a0pt`,
    turn !== null && `rotated ${Math.abs(turn)}°${Math.abs(turn) === 180 ? '' : turn > 0 ? ' clockwise' : ' counterclockwise'}`,
  ]
    .filter(Boolean)
    .join(', ');

const turnedTo = ({ turn, flipped }: Pick<Known, 'turn' | 'flipped'>) =>
  [flipped && 'mirrored', turn && `rotated ${Math.abs(turn)}°${turn === 180 ? '' : turn > 0 ? ' clockwise' : ' counterclockwise'}`].filter(Boolean).join(' and ');

export const en: Messages = {
  appTitle: 'PDF Diff',
  language: {
    label: 'Language',
  },
  drop: {
    prompt: 'Drop the old and the new PDF here',
    tooMany: (free) => (free === 1 ? 'Choose just one more' : 'Choose just the two PDFs you are comparing'),
    pick: 'Choose files',
    resumeHint: 'Have a review record (JSON) from last time? Put it in with the PDFs to go on where you stopped.',
    kinds: 'Drawings and documents are told apart automatically. When the tool cannot tell, it asks you.',
    kindsNote: 'Documents are compared by their wording only (not diagrams, pictures or formatting). You can switch between drawings and documents on the result page.',
    privacy: 'Your files are not sent anywhere outside this browser.',
    repository: 'GitHub repository',
  },
  ask: {
    question: 'The tool could not tell whether these are drawings or documents. How should they be compared?',
    as: { fixed: 'As drawings, slides or forms', flow: 'As documents, reports or contracts' },
    later: 'You can still switch afterwards with “Drawings | Documents” at the top',
  },
  mode: {
    label: 'What to compare',
    options: {
      fixed: {
        title: 'Drawings, slides, forms',
        hint: 'Each page has a fixed layout',
        compares: 'Compares the text, lines and pictures, page by page',
        short: 'Drawings',
      },
      flow: {
        title: 'Reports, contracts, manuals',
        hint: 'Text flows on to the next line or page',
        compares: 'Compares only the wording: not diagrams, pictures or formatting',
        short: 'Documents',
      },
    },
    // In brackets the hint goes on the title's line.
    described: (title, hint) => `${title} (${hint.charAt(0).toLowerCase()}${hint.slice(1)})`,
  },
  slot: {
    old: 'Old',
    new: 'New',
    swap: 'Swap old and new',
    swapDiscards: 'Review marks, notes and descriptions not saved in a review record (JSON) will be lost. Swap anyway?',
    loading: 'Loading…',
    pageCount: (n) => (n === 1 ? '1 page' : `${n} pages`),
    empty: (side) => `Drop the ${side} PDF`,
    remove: 'Remove this file',
  },
  openFailure: {
    encrypted: 'Cannot be opened: it is protected by a password. Choose a copy without the password',
    corrupt: 'Cannot be read as a PDF (it is damaged, or not a PDF)',
    unknown: 'Could not be loaded',
  },
  page: {
    previous: 'Previous page',
    next: 'Next page',
    of: (total) => `/ ${total}`,
    number: 'Page number',
    numberOld: 'Page number in the old file',
    numberNew: 'Page number in the new file',
  },
  view: {
    single: 'Single',
    side: 'Side by side',
    overlay: 'Overlay',
    noOverlay: 'Not available when comparing documents',
    overlayHint: {
      usual: 'Red is only in the old file, green only in the new one, gray is in both',
      support: 'Red is only in the old file, blue only in the new one, gray is in both',
    },
    legend: { oldOnly: 'Old only', newOnly: 'New only', both: 'Both' },
    holdSpace: 'Hold Space for old',
    spaceOnlySingle: 'Holding Space shows the old page in Single view only',
    turnedForOld: 'Switched to Side by side to show the text in the old file',
    toSingle: 'Go to Single',
    together: 'Scroll together',
    togetherHint: 'Scroll one file and the other goes to the same text. Turn it off to scroll each on its own',
    paging: {
      label: 'Page display',
      options: {
        continuous: { name: 'Continuous scroll', hint: 'The pages follow one another' },
        single: { name: 'One page at a time', hint: 'Scrolling stops at the end of a page; scroll again to go to the next one. Bookmark this URL to open the tool this way next time' },
      },
    },
    fit: 'Whole page',
    fitHint: 'Show the whole page (double-clicking the page does the same)',
    inColour: 'Show colors',
    inGrey: 'Show in gray',
    greyHint: 'Pages are shown in gray so that the colors of the changes stand out. The old and new pictures at the bottom keep their colors',
  },
  progress: (done, total) => `${done} / ${total} pages`,
  list: {
    // "Changes" is all of them; the button under it says "Changed".
    changes: { fixed: 'Changes', flow: 'Changes' },
    unexplained: 'Unexplained',
    moved: 'Moved only',
    unexplainedHint: 'Places that look different, where no change to the text or lines was found. Click to list only these',
    unexplainedNote: 'Unexplained: places that look different, where no change to the text or lines was found (a changed picture or fill, for example)',
    movedHint: 'Same content, only the position (of a drawing also the size) changed. Click to show these in the list and on the page',
    movedAndChanged: (count) =>
      `${count} ${count === 1 ? 'item that moved and whose words changed is' : 'items that moved and whose words changed are'} counted under both Changed and Moved`,
    search: 'Search the list and notes, or #12',
    kinds: 'Show only',
    /** The button for the items where a number changed, and what it does. */
    numbers: 'Numbers',
    numbersHint: 'Show only the items where a number changed (not lists numbered anew)',
    /** The box to tick beside the kinds, for the colours of eyes weak in red and green (see PaletteSwitch), and what it does. */
    support: 'Color-blind mode',
    supportHint: 'Colors that are easier to tell apart if you are red-green color-blind: added is blue, and words you search for get a border. Bookmark this URL to open the tool with these colors next time',
    targets: {
      label: 'Show only what changed in',
      any: 'All content',
      text: 'Text',
      table: 'Tables',
      stroke: 'Lines and symbols',
      page: 'Added or removed pages',
    },
    statuses: {
      label: 'Show only the status',
      any: 'Any status',
      unreviewed: 'Unreviewed',
      approved: 'OK',
      rejected: 'Needs action',
      dismissed: 'False alarm',
      noted: 'With a note',
    },
    needsAction: (count) => `${count} need${count === 1 ? 's' : ''} action`,
    needsActionHint: 'Show only the items that need action',
    reviewed: (status, note) =>
      [status, note === null ? null : `note: “${note}”`].filter((part) => part !== null).join('; '),
    withCount: (name, count) => `${name} (${count})`,
    shown: (count, open) => (open > 0 ? `Showing ${count} (${open} to review)` : `Showing ${count} (all reviewed)`),
    noMatch: 'Nothing matches',
    findOnPages: 'Search the pages',
    noTextMatch: (query) => `No changed text or note contains “${query}” (text that did not change is not searched)`,
    clearFilter: 'Show all',
    hiddenByFilters: (query, count) =>
      count === 1
        ? `The item that matches “${query}” is hidden by the other filters`
        : `The ${count} items that match “${query}” are hidden by the other filters`,
    clearOthers: 'Clear the other filters',
    running: (done, total) => `Comparing (${done} of ${total} pages). Items are numbered when it is done`,
    remaining: (left, total) => `${left} of ${total} left to review`,
    withUnexplained: (count) => ` (${count} unexplained among them)`,
    allReviewed: (total) => `All ${total} reviewed`,
    reviewedBut: (total, moved) => `All ${total} reviewed (not the ${moved} that only moved)`,
    movedRemaining: (left, total) => `Moved only: ${left} of ${total} left to review`,
    movedAllReviewed: (total) => `Moved only: all ${total} reviewed`,
    next: 'Next to review',
    nextHint: 'Go to the next item of the list that is not reviewed yet',
    undo: 'Undo',
    undoHint: (status, item, keys) => `Undo “${status}” on ${item} (${keys})`,
    groupOpen: (left) => `${left} left`,
    groupDone: 'Reviewed',
    suggest: {
      reflow: 'The lines and pages seem to break at other places, so the same text is listed as changes. Comparing as a document lists only changes to the wording (diagrams and drawn lines are not compared)',
      drawing: 'These pages look like drawings with many lines. Comparing as drawings finds changes to the lines too',
      textless: 'The text cannot be read on many pages. Comparing as drawings compares how the pages look',
    },
    recognizedThen: '. ',
    recognized: {
      flow: {
        found: 'These look like documents, so only the wording was compared. Diagrams, pictures and formatting were not compared',
        switch: 'Switch to drawings, slides or forms',
      },
      fixed: {
        found: 'Compared as drawings, slides or forms',
        switch: 'Switch to documents',
      },
    },
    suggestAction: {
      flow: 'Compare as a document',
      fixed: 'Compare as drawings',
    },
    swapped: (old, now) =>
      `By the dates written in the PDFs, the old one is the newer (old ${day(old)}, new ${day(now)}). They may be the wrong way round`,
    swapAction: 'Swap them and compare again',
    ordered: (by) =>
      `Old and new were told by ${by === 'names' ? 'the file names' : 'the dates written in the PDFs'}. If that is the wrong way round, swap them with ⇄ above`,
    none: 'No changes',
    noneCompared: 'No changes in the text that could be compared',
    allPages: 'Show all page numbers',
    identical: 'The two files are exactly the same',
    identicalHint: 'The same file may have been chosen twice.',
    chooseAgain: 'Choose other files',
    imageOnly: (files) =>
      files.old && files.new
        ? 'Both PDFs are only pictures: no text or lines can be read from them. Only how the pages look is compared'
        : files.old
          ? 'The old PDF is only pictures: no text or lines can be read from it. All the text and lines of the new PDF are listed as added'
          : 'The new PDF is only pictures: no text or lines can be read from it. All the text and lines of the old PDF are listed as removed',
    page: (old, now) =>
      old !== null && now !== null
        ? old === now
          ? `Page ${now}`
          : `Page ${old} (old) → ${now} (new)`
        : old !== null
          ? `Page ${old} (old)`
          : `Page ${now} (new)`,
    failed: 'The comparison failed',
    otherKept: (way, count, unsaved) =>
      `The review marks and notes you gave in “${way}” (${count}) are kept: switch back with “${way}” above` +
      (unsaved ? '. They are not saved in a review record (JSON) yet' : ''),
    textOnly: 'Only the text was compared. Changes to diagrams and images, and to formatting (strikethrough, underline, color and so on), are not detected',
    noText: 'A PDF without text cannot be compared as a document, so they were compared as drawings',
    textless: (pages, all = false) =>
      `Pages whose text cannot be read were not compared (${sides(pages, all)}): their text is a picture or drawn as shapes, or they hold only diagrams or pictures`,
    outlined: (pages, all = false) =>
      `On ${sides(pages, all)}, the text is drawn as shapes and cannot be read as text. Differences in it are listed as line segments added and removed`,
    pictured: (pages, all = false) =>
      [
        pages.old.length > 0 &&
          `On ${sides({ old: pages.old, new: [] }, all)}, the text is a picture and cannot be read: the text of the new file there is listed as added`,
        pages.new.length > 0 &&
          `On ${sides({ old: [], new: pages.new }, all)}, the text is a picture and cannot be read: the text of the old file there is listed as removed`,
      ]
        .filter(Boolean)
        .join('. '),
    repenned: (pages, widths, dashes, all = false) =>
      `On ${sides(pages, all)}, the ${[widths && 'line widths', dashes && 'dash patterns'].filter(Boolean).join(' and ')} differ throughout, ` +
      'most likely because of the plot (print) settings. Lines that differ only in this are not listed',
    throughText: (pages, places, all = false) =>
      `On ${sides(pages, all)}, lines stop beside a text in one version and run on across it in the other, in ${places} ${places === 1 ? 'place' : 'places'}. ` +
      'The lines are the same, so this is not listed',
    throughTextToo: (places) =>
      `, nor ${places === 1 ? 'is 1 place' : `are ${places} places`} where a line stops beside a text in one version and runs on across it in the other`,
    timedOut: 'The two texts differ too much to be compared in the time allowed',
    wholeFile: 'Headers and footers',
    repeated: 'The same change on several pages',
    repeatedPages: (count) => `${count} pages`,
  },
  item: {
    changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
    // The font, not the text: “made smaller” was read as a smaller box, or as text cut down.
    restyled: (value, how) => `“${value}” ${how}`,
    restyledWay: (change) =>
      change === null
        ? 'restyled'
        : [change.size && (change.size[1] < change.size[0] ? 'font smaller' : 'font larger'), change.turn !== null && 'rotated']
            .filter(Boolean)
            .join(', '),
    restyledTo,
    added: (value) => `“${value}” added`,
    removed: (value) => `“${value}” removed`,
    moved: (value) => `“${value}” moved`,
    relaid: (value) => `“${value}” layout changed`,
    sameWords: ' (same words)',
    // Line segments, as 線分: "4 lines added" reads as lines of text on a form or a slide.
    strokesAdded: (count) => `${strokes(count)} added`,
    strokesRemoved: (count) => `${strokes(count)} removed`,
    strokesChanged: (count) => `${strokes(count)} changed`,
    strokesReplaced: (was, now) => `${was} → ${now} line segments changed`,
    strokesMoved: (count) => `${strokes(count)} moved`,
    markAdded: (name) => `Symbol “${name}” added`,
    markRemoved: (name) => `Symbol “${name}” removed`,
    markMoved: (name) => `Symbol “${name}” moved`,
    markChanged: (was, now) => `Symbol ${was} → ${now}`,
    markRedrawn: (name) => `Symbol “${name}” drawn differently`,
    markTurned: (name, how) => `Symbol “${name}” ${how}`,
    turnedWay: ({ turn, flipped }) => [flipped && 'mirrored', turn && 'rotated'].filter(Boolean).join(' and '),
    turnedTo,
    markBy: (mark, text) => `${mark} (${text})`,
    figureMoved: (percent) => (percent === null ? 'Drawing moved' : `Drawing moved, ${percent > 100 ? 'enlarged' : 'reduced'} to ${percent}%`),
    pageAdded: 'Page added',
    pageRemoved: 'Page removed',
    unexplained: 'Unexplained difference',
    separator: ' / ',
    header: (text) => `Header: ${text}`,
    footer: (text) => `Footer: ${text}`,
    renumbered: (oldValue, newValue) => `Numbering ${oldValue} → ${newValue}`,
    places: (count) => ` (${count} places)`,
    sentence: (value, count) => `“${value}” changed in ${count} places`,
    movedChanged: (value, changes) => `“${value}” moved (${changes})`,
    changedPlaces: (count) => (count === 1 ? '1 change' : `${count} changes`),
    inTable: (where, text) => `${where}: ${text}`,
    cellAt: (row, column) => `${row}, ${column}`,
    cellPart: (column, text) => `${column} ${text}`,
    tableHead: 'Heading',
    rowAdded: (values) => `Row added: ${values}`,
    rowRemoved: (values) => `Row removed: ${values}`,
    columnAdded: (name) => `Column added: ${name}`,
    columnRemoved: (name) => `Column removed: ${name}`,
    tableAdded: (name) => `Table “${name}” added`,
    tableRemoved: (name) => `Table “${name}” removed`,
    tableMoved: (name) => `Table “${name}” moved`,
    tableRelaid: (name) => `Table “${name}” layout changed`,
    tableRestyled: (name, how) => `Table “${name}” ${how}`,
    sameContents: ' (same contents)',
    contentsApart: ' (changes in it listed separately)',
  },
  sheet: {
    called: (page, sheet) => `${sheet} (${page})`,
    printed: (page) => `printed page ${page}`,
    side: (side, sheet) => `${side} · ${sheet}`,
    several: (names, total) => `Sheets: ${names.join(', ')}${total === null ? '' : ` and others, ${total} in all`}`,
    printedOn: (names, total) => `printed pages ${names.join(', ')}${total === null ? '' : ` and others, ${total} in all`}`,
  },
  where: {
    block: (head) => (head === null ? 'title block' : `title block, “${head}”`),
    outside: (part) => ['outside the frame', partOf(part, PARTS)].filter(Boolean).join(', '),
    pageNumber: 'page number',
    inFigure: (figure, spot) => `${figure}, ${spot}`,
    title: (figure) => `${figure} (title)`,
    axes: (within, outside, { near, part }) =>
      [within.length > 0 && `grid ${within.join(' / ')}`, outside.length > 0 && `outside grid ${outside.join(' / ')}`, near, part].filter(Boolean).join(', '),
    field: (name, near) => [`zone ${name}`, near].filter(Boolean).join(', '),
    near: (label) => `near “${label}”`,
    clause: (section, number) => `${section}, item ${number}`,
    old: (clause) => `${clause} (old)`,
    part: (part) => partOf(part, PARTS),
    partOfPage: (part) => (partOf(part, PARTS) ? `${partOf(part, PARTS)} of page` : ''),
  },
  review: {
    unreviewed: 'Unreviewed',
    approved: 'OK',
    rejected: 'Needs action',
    dismissed: 'False alarm',
  },
  detail: {
    lookCloser: 'Scroll to zoom, drag to move, double-click to reset',
    lookReset: 'Reset',
    empty: 'Pick a change in the list or on the page to review it here',
    note: 'Note',
    noteRejected: 'Note: what needs doing',
    askTitle: (number) =>
      `${number === undefined ? 'It' : `#${number}`} needs action. You can write what is to be done (or leave it)`,
    askNext: 'Next',
    askSkip: 'Next, no note',
    askKeep: 'Next, keep old note',
    verdictHint: {
      approved: 'This change is fine',
      rejected: 'This change needs something done: a fix, a check, someone told. Say what in the note',
      dismissed: 'Nothing really changed here: the tool was wrong',
    },
    verdictPressed: '. Click it again to make it unreviewed (key: U)',
    fold: 'Hide the crops and the note',
    unfold: 'Show the crops and the note',
    foldHint: 'Fold the crops and the note box down to one line, to give the page and the list more room. Notes are kept',
    unfoldHint: 'Show the crops of the selected change and its note box',
    whole: 'Full text',
    wholeTitle: (number) => (number === undefined ? 'Full text' : `Full text of #${number}`),
    wholeSame: 'Old and new (same words)',
    wholePlaces: (count) => `Changes (${count})`,
    wholeCells: (count) => `Cells of the row (${count})`,
    wholeColumnCells: (count) => `Cells of the column (${count})`,
    cell: (name, value) => `${name}: ${value}`,
    wholeContext: 'In the sentence',
    wholeTable: 'Where in the table',
    tableTitle: 'Title of the table',
    tableName: (caption) => `Table: ${caption}`,
    tableRow: (row) => `Row: ${row}`,
    tableColumn: (column) => `Column: ${column}`,
    close: 'Close',
    // The two files apart by a semicolon: the pages of each are listed with commas.
    repeated: (count, pages) =>
      `The same change is on ${count} pages: ${[sides({ old: pages.old, new: [] }), sides({ old: [], new: pages.new })]
        .filter(Boolean)
        .join('; ')}`,
  },
  several: {
    open: (count, kinds, shown, apart) =>
      `${count} to review${shown ? ' in the list' : ''}` +
      (kinds > 1 ? `: ${kinds} different changes` : apart ? ', the same kind but each a different change' : ', all the same kind of change'),
    openHint: 'Pick a change to review all its items at once',
    picked: (count, kinds, apart) =>
      kinds > 1
        ? `The ${count} selected: ${kinds} different changes`
        : apart
          ? `The ${count} selected are the same kind, but each is a different change`
          : `All ${count} selected are the same kind of change`,
    apart: '(each a different change)',
    count: (count) => `${count} ${count === 1 ? 'item' : 'items'}`,
    more: (kinds) => `Show ${kinds} more ${kinds === 1 ? 'change' : 'changes'}`,
    pickHint: (count) => `Select all ${count} with this change`,
    showHint: 'Show this item',
    stepHint: 'Each click shows the next item with this change on the page',
    drop: 'Leave out',
    dropHint: 'Take this change out of the selection',
    selected: (count) => `${count} selected`,
    clear: 'Clear selection',
    left: (count) => `${count} already reviewed ${count === 1 ? 'was' : 'were'} not selected`,
    same: (count) => `Select all ${count} with this change`,
    others: (count) => `${count} other${count === 1 ? '' : 's'} selected`,
    back: 'Back to the selection',
    summary: 'Back to the summary',
    summaryHint: 'Back to what is left to review, summed up by change',
    tick: 'Select, to mark several at once',
    pick: (count, some) => (some ? `Select ${count} unreviewed` : `Select these ${count}`),
    pickThese: (group) => `Select the items ${group === null ? 'shown' : `of “${group}”`} together, to mark them all at once`,
    letGo: 'Unselect',
    verdictHint: (count, status) => `Mark all ${count} “${status}”`,
    note: (count, after) => (after ? 'Note (added after existing notes)' : `Note (for all ${count})`),
    askTitle: (count, after) =>
      `${count} need action. You can write what is to be done ` +
      `(it goes on all ${count}${after ? ', after the notes they have' : ''}; or leave it)`,
    said: (count, status) => `${count} marked “${status}”`,
    undoHint: (status, count, keys) => `Undo “${status}” on ${count} items (${keys})`,
    fold: 'Hide the summary',
    unfold: 'Show the summary',
    selection: { fold: 'Hide the selection and note', unfold: 'Show the selection and note' },
  },
  export: {
    button: 'Export',
    json: 'Review record (JSON, to continue the review later)',
    csv: 'List (CSV, for Excel)',
    csvShown: (count) => `The ${count} shown, as a list (CSV, for Excel)`,
    csvAll: (count, moved) =>
      moved > 0
        ? `All ${count}, as a list (CSV, for Excel; ${moved} of them moved only)`
        : `All ${count}, as a list (CSV, for Excel)`,
    fileName: (oldName, newName, way) => `diff_${way.toLowerCase()}_${stems(oldName, newName)}`,
    shownSuffix: (narrowed) => (narrowed ? '_filtered' : '_without_moved_only'),
  },
  draft: {
    none: 'None',
    there: 'Shown',
    valueChanged: 'Value changed',
    textChanged: 'Text changed',
    noteChanged: 'Note changed',
    cellChanged: (row, column) => (row === '' && column === '' ? 'Table changed' : `Table changed at “${[row, column].filter(Boolean).join(' / ')}”`),
    headChanged: 'Table heading changed',
    renumbered: 'Renumbered',
    added: (text) => (text === null ? 'Note added' : `“${text}” added`),
    removed: (text) => (text === null ? 'Note deleted' : `“${text}” deleted`),
    moved: (text) => (text === null ? 'Note moved' : `“${text}” moved`),
    movedChanged: 'Note moved and reworded',
    relaid: (text) => `${text === null ? 'Note' : `“${text}”`}: line breaks or spacing changed`,
    sameWords: '(same wording)',
    resized: (text) => `${text === null ? 'Note' : `“${text}”`}: text size changed`,
    turned: (text) => `${text === null ? 'Note' : `“${text}”`} turned`,
    points: (size) => `${size} pt`,
    degrees: (turn) => `Turned ${Math.abs(turn)}° ${turn > 0 ? 'clockwise' : 'counterclockwise'}`,
    asBefore: 'Original direction',
    table: {
      added: (name) => `Table${name && ` “${name}”`} added`,
      removed: (name) => `Table${name && ` “${name}”`} deleted`,
      moved: (name) => `Table${name && ` “${name}”`} moved`,
      relaid: (name) => `Table${name && ` “${name}”`}: layout changed`,
      changed: (name) => `Table${name && ` “${name}”`}: text size or direction changed`,
    },
    row: { added: (name) => `Table row${name && ` “${name}”`} added`, removed: (name) => `Table row${name && ` “${name}”`} deleted`, moved: (name) => `Table row${name && ` “${name}”`} moved` },
    column: { added: (name) => `Table column${name && ` “${name}”`} added`, removed: (name) => `Table column${name && ` “${name}”`} deleted`, moved: (name) => `Table column${name && ` “${name}”`} moved` },
    sheetAdded: (name) => `Sheet${name && ` “${name}”`} added`,
    sheetRemoved: (name) => `Sheet${name && ` “${name}”`} deleted`,
    figureMoved: 'Figure moved on the sheet',
    figureResized: 'Figure resized',
    percent: (scale) => `${Math.round(scale * 100)}%`,
    oldPlace: 'Original position',
    away: (way) => `${wayText(way, ['right', 'left', 'down', 'up'], ', ', true)} from there (on paper)`,
    markChanged: 'Symbol changed',
    markAdded: 'Symbol added',
    markRemoved: 'Symbol deleted',
    markMoved: (mark) => `Symbol “${mark}” moved`,
    markTurned: (mark) => `Symbol “${mark}” turned`,
    flipped: 'Mirrored left to right',
    andInside: (text) => `${text} (lines inside it changed too)`,
    shapeMoved: 'Shape moved',
    leaderMoved: (note) => `Leader of note “${note}” changed`,
    leaderAdded: (note) => `Leader of note “${note}” added`,
    leaderRemoved: (note) => `Leader of note “${note}” deleted`,
    toOldNote: 'From the old position of the note',
    toNewNote: 'From the new position of the note',
    dashed: 'Dashed line',
    solid: 'Solid line',
    dashesChanged: 'Line type changed',
    widthChanged: 'Line weight changed',
    width: (mm) => `${mm.toFixed(2)} mm`,
    cells: ' / ',
    separator: ' / ',
    cell: (column, value) => `${column}: ${value}`,
  },
  ai: {
    button: 'Draft text',
    working: (done, total) => `AI ${done}/${total}`,
    hint: 'Drafts “Change”, “Before” and “After” for each change (optional)',
    title: 'Draft the descriptions',
    lead: 'Writes “Change”, “Before” and “After” for each change. You can edit them afterwards. Comparing and exporting all work without this.',
    own: {
      title: 'Drafts by the tool',
      what: 'The tool can describe changed text and values, things that moved, and symbols explained in a legend on the sheet. Nothing is sent, and it is free.',
      write: (count, shown) => `Write ${count}${shown ? ' shown' : ''}`,
      wrote: (count) => `${count} ${count === 1 ? 'description' : 'descriptions'} written`,
      nothing: 'There is no change the tool can describe by itself',
      done: 'Nothing is left that the tool can describe by itself',
    },
    rest: {
      title: 'Drafts by AI for the rest (optional)',
      nothing: 'Nothing is left for an AI.',
      all: 'Let the AI also write what the tool can',
    },
    url: 'URL of the AI service',
    urlHint: 'Pick one from the list, or paste the API URL from the service’s documentation',
    key: 'API key',
    keyHint: 'Not saved: it is gone when the page is closed or reloaded',
    model: 'Model',
    modelHint: 'Use a model that can read images',
    load: 'Load the list',
    loading: 'Loading…',
    loaded: (count, pictures) =>
      `${count} ${count === 1 ? 'model' : 'models'} to choose from${pictures ? '. Pick one that can read images' : ''}`,
    sends: (host, pictures) =>
      `“Start” sends ${pictures ? 'pictures of each change (old and new), its text, its place, and the sheet number and title' : 'the text of each change, the sentence it is in, and its place'} to ${host ?? 'the service at the URL above'}. The PDF files themselves are not sent. The service charges you as agreed with it.`,
    scope: (count, which) =>
      count === 0
        ? 'There are no changes to describe'
        : `The AI will describe ${count} ${count === 1 ? 'change' : 'changes'}${{ all: '', shown: ' shown in the list', rest: ' that have no description yet', left: ' that the tool cannot' }[which]} (false alarms are left out)`,
    once: (count) => `. It is asked about identical changes only once, so about ${count}`,
    again: (count) => `Also redo the ${count} already described (this overwrites your own edits)`,
    left: (most, left) => `At most ${most} at a time. For the other ${left}, press “Start” again afterwards`,
    start: 'Start',
    stop: 'Stop',
    close: 'Close',
    progress: (done, total) => `${done} of ${total} done. It goes on if you close this window`,
    ended: (written, unsure, failed) =>
      written === 0
        ? 'Nothing could be described'
        : `${written} ${written === 1 ? 'change' : 'changes'} described` +
          (unsure > 0 ? `. Please check ${unsure} of them (marked “?” in the list)` : '') +
          (failed > 0 ? `. ${failed} could not be described` : ''),
    aborted: (written) => (written === 0 ? 'Stopped' : `Stopped. What is written so far is kept (${written})`),
    details: 'Details',
    faults: {
      empty: 'Enter the URL',
      invalid: 'This is not a valid URL',
      insecure: 'http:// would send the key unencrypted, so it cannot be used (except for localhost on this computer)',
    },
    needsKey: 'Enter the API key',
    needsModel: 'Enter the model',
    failures: {
      key: 'The API key was not accepted. Check the key and what it is allowed to do',
      credit: 'There is no credit or quota left. Check your account with the service',
      missing: 'The URL or the model was not found. Check both',
      network: 'Could not connect. Check the URL and your network. Services that do not allow use from a browser cannot be used',
      busy: 'The service is busy, or its rate limit was reached. Try again in a while',
      timeout: 'There was no answer in time',
      refused: 'The service declined to answer',
      cut: 'The answer was cut off. Try another model',
      other: 'The service returned an error. Check also that the model can read images',
    },
    says: (detail) => `The service says: ${detail}`,
    noModels: 'The list of models could not be loaded. Type the name of the model',
    fields: { what: 'Change', before: 'Before', after: 'After' },
    by: { tool: 'Tool draft', ai: 'AI draft', unsure: 'AI draft, check it', person: 'Edited by hand' },
    byHint: 'Also in the “Written by” column of the CSV',
  },
  resume: {
    waiting: (name, old, now) =>
      `${name} is loaded. Add the same two PDFs (old: ${old}, new: ${now}): once they are compared, the review marks and notes come back`,
    applied: (name, applied, written, missing) =>
      (applied === 0 && written === 0 && missing === 0
        ? `${name} has no review marks or notes`
        : applied === 0 && written > 0
          ? `Restored the descriptions of ${written} ${written === 1 ? 'change' : 'changes'} from ${name}`
          : `Restored the review marks and notes of ${applied} ${applied === 1 ? 'change' : 'changes'}${written > 0 ? `, and the descriptions of ${written},` : ''} from ${name}`) +
      (missing > 0 ? `. ${missing} more could not be restored: their changes were not found` : ''),
    switched: (way) => `Compared as “${way}”, as in the record`,
    switchedTo: (way) => `They will be compared as “${way}”, as in the record`,
    otherFiles: (name) => `${name} is the record of other files: no review marks or notes were restored`,
    reversed: (name) =>
      `${name} is the record of these two files the other way round. Swap them, and the review marks and notes come back`,
    otherMode: (name, way) =>
      `${name} is the record of these files compared as “${way}”. Compare them that way, and the review marks and notes come back`,
    notRecord: (name) => `${name} is not a review record (JSON) exported by this tool`,
    several: 'Choose just one record (JSON)',
  },
  find: {
    placeholder: 'Find text on the pages',
    sides: 'In which file',
    previous: 'Previous',
    next: 'Next',
    close: 'Close',
    none: 'Not in either file',
    textless: (old, now) =>
      `Pages without text data (scans) cannot be searched: ${[old > 0 && `${old} in the old file`, now > 0 && `${now} in the new file`].filter(Boolean).join(', ')}`,
  },
  newComparison: {
    button: 'New comparison',
    discards: 'Review marks, notes and descriptions not saved in a review record (JSON) will be lost. Start a new comparison?',
    withDropped: (count) => (count === 1 ? 'Start a new comparison with this PDF? This one will be closed, and you choose the other PDF next' : 'Start a new comparison with these two PDFs? This one will be closed'),
    lost: 'Review marks, notes and descriptions not saved in a review record (JSON) will be lost.',
    start: 'Start',
    stay: 'Stay here',
  },
  csv: {
    header: ['No.', 'Old page', 'New page', 'Type', 'Old', 'New', 'Status', 'Note'],
    kind: {
      added: 'Added',
      removed: 'Removed',
      changed: 'Changed',
      moved: 'Moved only',
      unexplained: 'Unexplained',
    },
    sheet: ['Sheet no.', 'Sheet title'],
    printed: ['Old printed page', 'New printed page'],
    place: 'Location',
    strokes,
    mark: (name) => `Symbol “${name}”`,
    markTurned: turnedTo,
    figure: (lines, texts) => `drawing (${strokes(lines)}${texts > 0 ? `, ${texts} ${texts === 1 ? 'text' : 'texts'}` : ''})`,
    figureScaled: (percent) => `size of the drawing ${percent}%`,
    page: 'Page',
    movedText: 'Moved',
    apart: (kind) => `${kind} (changes in it listed separately)`,
    restyled: 'Restyled',
    restyledTo,
    movedChanged: 'Moved and changed',
    renumbered: 'Renumbered',
    inHeader: (kind) => `Header ${kind.toLowerCase()}`,
    inFooter: (kind) => `Footer ${kind.toLowerCase()}`,
    inTable: (kind) => `Table ${kind.toLowerCase()}`,
    tableRow: (kind) => `Table row ${kind.toLowerCase()}`,
    tableColumn: (kind) => `Table column ${kind.toLowerCase()}`,
    wholeTable: (kind) => `Whole table ${kind.toLowerCase()}`,
    relaid: 'Layout changed',
    tableNames: ['Table', 'Row', 'Column'],
    tableHead: 'Heading',
    history: ['Change', 'Before', 'After', 'Written by'],
    writtenBy: { tool: 'Tool', ai: 'AI', unsure: 'AI (check)', person: 'Person' },
    several: (kind, count) => `${kind} (${count} places)`,
    changes: 'What changed',
    context: 'In the sentence',
    pageRuns: (runs) => runs.join(', '),
    part: {
      changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
      added: (value) => `“${value}” added`,
      removed: (value) => `“${value}” removed`,
    },
  },
};
