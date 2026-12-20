import { pageRuns, type SidePages } from '../core/report';
import { stems, type Messages } from './ja';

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

export const en: Messages = {
  appTitle: 'PDF Diff',
  language: {
    label: 'Language',
  },
  drop: {
    prompt: 'Drop the old and the new PDF here',
    tooMany: (free) => (free === 1 ? 'Choose just one more' : 'Choose just the two PDFs you are comparing'),
    pick: 'Choose files',
    resumeHint: 'Have a review record (JSON) from last time? Put it in with the PDFs to go on where you stopped',
    privacy: 'Your files are not sent anywhere outside this browser',
  },
  mode: {
    label: 'What to compare',
    choose: 'First, choose what you are comparing (above)',
    options: {
      fixed: {
        title: 'Drawings, slides, forms',
        hint: 'The page layout stays the same',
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
    // The hint begins a line of its own on the empty page; in brackets it goes on the title's line.
    described: (title, hint) => `${title} (${hint.charAt(0).toLowerCase()}${hint.slice(1)})`,
    switchDiscards: 'Review marks and notes not saved in a review record (JSON) will be lost. Compare the other way?',
  },
  slot: {
    old: 'Old',
    new: 'New',
    swap: 'Swap old and new',
    swapDiscards: 'Review marks and notes not saved in a review record (JSON) will be lost. Swap anyway?',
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
    overlayHint: 'Red is only in the old file, blue only in the new one, gray is in both',
    legend: { oldOnly: 'Old only', newOnly: 'New only', both: 'Both' },
    holdSpace: 'Hold Space for old',
    fit: 'Whole page',
    fitHint: 'Show the whole page (double-clicking the page does the same)',
  },
  progress: (done, total) => `${done} / ${total} pages`,
  list: {
    // "Changes" is all of them; the button under it says "Changed".
    changes: { fixed: 'Changes', flow: 'Changes' },
    unexplained: 'Unexplained',
    moved: 'Moved only',
    unexplainedHint: 'Places that look different, where no change to the text or lines was found. Click to list only these',
    unexplainedNote: 'Unexplained: places that look different, where no change to the text or lines was found (a changed picture or fill, for example)',
    movedHint: 'Same content, only the position changed. Click to show these in the list and on the page',
    movedAndChanged: (count) =>
      `${count} ${count === 1 ? 'item that moved and whose words changed is' : 'items that moved and whose words changed are'} counted under both Changed and Moved`,
    search: 'Search the list and notes, or #12',
    kinds: 'Show only',
    /** The button for the items where a number changed, and what it does. */
    numbers: 'Numbers',
    numbersHint: 'Show only the items where a number changed (not lists numbered anew)',
    targets: {
      label: 'Show only what changed in',
      any: 'All content',
      text: 'Text',
      table: 'Tables',
      stroke: 'Line segments',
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
    suggestAction: {
      flow: 'Compare as a document',
      fixed: 'Compare as drawings',
    },
    swapped: (old, now) =>
      `By the dates written in the PDFs, the old one is the newer (old ${day(old)}, new ${day(now)}). They may be the wrong way round`,
    swapAction: 'Swap them and compare again',
    ordered: (by, older, newer) =>
      `By ${by === 'names' ? 'their names' : 'the dates written in the PDFs'}, “${older}” was taken as the old file and “${newer}” as the new one. If that is the wrong way round, swap them with ⇄ above`,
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
    timedOut: 'The two texts differ too much to be compared in the time allowed',
    wholeFile: 'Headers and footers',
    repeated: 'The same change on several pages',
    repeatedPages: (count) => `${count} pages`,
  },
  item: {
    changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
    restyled: (value) => `“${value}” restyled`,
    added: (value) => `“${value}” added`,
    removed: (value) => `“${value}” removed`,
    moved: (value) => `“${value}” moved`,
    movedSame: (value) => `“${value}” moved (same words)`,
    // Line segments, as 線分: "4 lines added" reads as lines of text on a form or a slide.
    strokesAdded: (count) => `${count} ${count === 1 ? 'line segment' : 'line segments'} added`,
    strokesRemoved: (count) => `${count} ${count === 1 ? 'line segment' : 'line segments'} removed`,
    strokesChanged: (count) => `${count} ${count === 1 ? 'line segment' : 'line segments'} changed`,
    strokesMoved: (count) => `${count} ${count === 1 ? 'line segment' : 'line segments'} moved`,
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
    changedPlaces: (count) => `${count} changes`,
    inTable: (where, text) => `${where}: ${text}`,
    cellAt: (row, column) => `${row}, ${column}`,
    cellPart: (column, text) => `${column} ${text}`,
    tableHead: 'Heading',
    rowAdded: (values) => `Row added: ${values}`,
    rowRemoved: (values) => `Row removed: ${values}`,
    columnAdded: (name) => `Column added: ${name}`,
    columnRemoved: (name) => `Column removed: ${name}`,
  },
  review: {
    unreviewed: 'Unreviewed',
    approved: 'OK',
    rejected: 'Needs action',
    dismissed: 'False alarm',
  },
  detail: {
    note: 'Note',
    noteRejected: 'Note: what needs doing',
    verdictHint: {
      approved: 'This change is fine',
      rejected: 'This change needs something done: a fix, a check, someone told. Say what in the note',
      dismissed: 'Nothing really changed here: the tool was wrong',
    },
    verdictPressed: '. Press it again to make it unreviewed',
    fold: 'Hide the crops and the note',
    unfold: 'Show the crops and the note',
    foldHint: 'Fold the crops and the note box down to one line, to give the page and the list more room. Notes are kept',
    unfoldHint: 'Show the crops of the selected change and its note box',
    whole: 'Full text',
    wholeTitle: (number) => (number === undefined ? 'Full text' : `Full text of #${number}`),
    wholeSame: 'Old and new (same words)',
    wholePlaces: (count) => `Changes (${count})`,
    wholeCells: (count) => `Cells of the row (${count})`,
    cell: (column, value) => `${column}: ${value}`,
    wholeContext: 'In the sentence',
    wholeTable: 'Where in the table',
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
    shownSuffix: '_filtered',
  },
  resume: {
    waiting: (name, old, now) =>
      `${name} is loaded. Add the same two PDFs (old: ${old}, new: ${now}): once they are compared, the review marks and notes come back`,
    applied: (name, applied, missing) =>
      (applied === 0 && missing === 0
        ? `${name} has no review marks or notes`
        : `Restored the review marks and notes of ${applied} ${applied === 1 ? 'change' : 'changes'} from ${name}`) +
      (missing > 0 ? `. ${missing} more could not be restored: their changes were not found` : ''),
    switched: (picked, way) => `You picked “${picked}”; compared as “${way}”, as in the record`,
    switchedTo: (way) => `Set to compare as “${way}”, as in the record`,
    otherFiles: (name) => `${name} is the record of other files: no review marks or notes were restored`,
    reversed: (name) =>
      `${name} is the record of these two files the other way round. Swap them, and the review marks and notes come back`,
    otherMode: (name, way) =>
      `${name} is the record of these files compared as “${way}”. Compare them that way, and the review marks and notes come back`,
    notRecord: (name) => `${name} is not a review record (JSON) exported by this tool`,
    several: 'Choose just one record (JSON)',
  },
  newComparison: {
    button: 'New comparison',
    discards: 'Review marks and notes not saved in a review record (JSON) will be lost. Start a new comparison?',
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
    strokes: (count) => (count === 1 ? '1 line segment' : `${count} line segments`),
    page: 'Page',
    movedText: 'Moved',
    restyled: 'Restyled',
    movedChanged: 'Moved and changed',
    renumbered: 'Renumbered',
    inHeader: (kind) => `Header ${kind.toLowerCase()}`,
    inFooter: (kind) => `Footer ${kind.toLowerCase()}`,
    inTable: (kind) => `Table ${kind.toLowerCase()}`,
    tableRow: (kind) => `Table row ${kind.toLowerCase()}`,
    tableColumn: (kind) => `Table column ${kind.toLowerCase()}`,
    tableNames: ['Table', 'Row', 'Column'],
    tableHead: 'Heading',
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
