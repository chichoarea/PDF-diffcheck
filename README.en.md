# PDF-diffcheck

[日本語](README.md) | English | [中文](README.zh.md)

See what changed between two versions of a PDF. Drop in the old and the new file: the changes are marked on the pages and listed one by one, so you can check each of them and export the result.

It all runs in your browser. **Your files are not sent anywhere**: there is no server, and the page is not allowed to connect to any other site.

**Open it: https://chichoarea.github.io/PDF-diffcheck/**

## How to use it

1. Choose what you are comparing (see the table below).
2. Drop the old and the new PDF onto the page, or press "Choose files". Put in one after the other, the first is taken as the old version. Put in together, they are put in order by the dates written in them, where those say which one is newer; where they do not, by their names (v9 and v10, rev A and rev B, old and new, draft and final); otherwise in the order your system gives them. Where the tool changed the order, the list says so. The button between the two swaps them. A file put in by mistake comes out with the × at its top right.
3. The comparison starts by itself. The changes are listed on the right and marked on the pages. Long files take a while: two drawing sets of about 175 pages each took about 20 seconds on the computer it was tested on, and the list fills in page by page meanwhile.
4. Go through the list and mark each change OK, Needs action, or False alarm (nothing really changed there), with a note where needed. "Next to review" takes you to the next change you have not looked at; "Undo" takes back a mark given by mistake. Where the same change comes many times (a name replaced all through a contract, say), the different changes are listed below the pages once the files are compared: pick one to select all of its items, and mark them in one go.
5. Export: a list for Excel (CSV), or the review record (JSON). While the list is narrowed down, the CSV can also be of only the changes shown.

Nothing is kept in the browser. To keep your review, export the review record (JSON) before you close the page; a CSV cannot be read back in. To go on with it another time, put that file in again together with the same two PDFs: once they are compared, your review marks and notes come back.

## Drawings or documents

Whether the text flows from one version to the next decides how the two are compared. Choose one before you drop the files:

| Choice | For | What is compared |
|---|---|---|
| **Drawings, slides, forms** | Files whose pages keep their layout: CAD drawings, slides, forms | Each page with its counterpart in the other file: the text and the lines, then the pixels, for differences the text and lines do not account for |
| **Reports, contracts, manuals** | Files whose text flows: a sentence added on page 3 pushes what follows on to the next line or page | The text only, from beginning to end, sentence by sentence. Diagrams and pictures are not compared |

A PDF with no text and no lines (a scan, for example) is compared page by page as a picture, whichever you choose. When the files look better suited to the other choice, the result says so and offers to compare them again that way.

## Reading the result

- **The list** on the right starts with the numbers (in drawings: changes, unexplained, moved only) and how far the review has come. As you scroll down the list, the numbers and the notes go up out of sight; how far the review has come, the search and the filters stay at the top. Then each change is on one line, numbered, page by page: `30 days → 60 days`, `“bracing” removed`, `4 line segments added`. In drawings, a second line in grey says where on the sheet that is, by whatever the drawing has to tell it: the axes (`grid X2–X3 / Y0`), the zone of the frame, the title of the figure, the clause of a note (`CONCRETE, item 5`), the table, the title block, or what is written near it (`near “PANTRY”`); where there is none of these, which part of the page. The CSV has it in a column of its own. You can search the list (`#12` finds item 12), and show only one kind of change, only text, tables, line segments or pages, only what is unreviewed, OK, needs action, a false alarm or has a note, or only the changes where a number changed. In drawings, the same change of text at the same place on three pages or more (the edition in the header of every sheet, say) is one line at the top of the list, with the number of pages it is on; select it to see which pages, at the bottom. To select several changes, point at a line and tick the box that appears in front of it; hold Shift and click another line to select all up to there; and the heading of a page, and the count of a narrowed list, have a button that selects all of theirs.
- **Notes above the list** appear when something needs your attention: the files may be the wrong way round (going by the dates written in them), they may compare better the other way, or some pages could not be read as text.
- **The marks on the pages**: added and changed text in a blue box (a change shows the old value beside it; in drawings, where there is room for it), removed text in a red dashed box, moved text in gray dashed lines. In drawings, orange hatching marks an *unexplained* difference: the page looks different there, but no change to the text or lines was found there (a changed picture or fill, for example). Also in drawings, things that only moved are folded away under "Moved only": press it to show them.
- **Three views**: Single (the new version, with what did not change pale and gray; hold Space to see the old one), Side by side, and Overlay (drawings only: red is only in the old file, blue only in the new one; the top left of the page says so).
- **At the bottom**: the old and the new version of the selected change side by side, the buttons OK / Needs action / False alarm (click the one that is pressed to make the change unreviewed again), and a note. With several changes selected, it lists what they are, and the buttons and the note go for all of them, as does "Undo". With none selected, it lists the different changes still to review and how often each comes. For an unexplained difference, what is only in the old version is marked red there, and what is only in the new one blue. "Hide the crops and the note" folds it down to one line, to give the page and the list more room.

Keys: ↓ or J next change, ↑ or K previous, ← / → previous and next page (drawings), A OK, R needs action, F false alarm, U unreviewed, N next to review, ⌘Z (Ctrl+Z on Windows) undo the last mark, Shift + ↓ / ↑ select several, ⌘A (Ctrl+A) select all in the list, Esc drop the selection, 1 / 2 / 3 the three views, Space (held) the old version. To go to a page, type its number in the box at the top.

Mouse: in drawings the wheel zooms. In documents it scrolls, and turning it again at the end of a page goes on to the next one; Ctrl or ⌘ with the wheel, or a pinch, zooms. Drag to move the page, double-click to fit it again.

The interface is in Japanese, English and Chinese, picked from your browser's language. Change it at the top right of the start page; the choice is kept in the address (`?lang=en`), so a bookmark keeps it.

## Good to know

- Desktop browsers only, at least 1280 pixels wide. So far it has been tested only in a Chromium-based browser (the engine Chrome and Edge use); Firefox and Safari have not been tested.
- Compared as documents, only the wording is compared. Diagrams, pictures, fonts, colours, strikethrough and underlining are not, so no mark does not mean nothing changed.
- No OCR: text that is a picture, or is drawn as shapes, cannot be read as text. The result names the pages where that happens.
- Tables ruled into cells that both versions have are compared cell by cell, as documents and as drawings alike (“71 A 1: 0.39 → 0.4 / 1.31 → 1.3”, “Row added: …”; the names of the columns are in the bar below). A row put in does not turn every row under it into a change. In drawings, a table that only one version has is one change, and one that was only moved is listed under "Moved only". The CSV has a line for each cell that changed, with the table, the row and the column in columns of their own. Tables without rules (financial statements with only horizontal lines, tables in papers) are not recognized: they are read cell by cell, and a changed table shows up as scattered additions and removals; a report that is mostly such tables may read better compared as drawings. Pages in several columns or with many text boxes can show changes that are not there.
- In drawings, notes of several lines (general notes, remarks) are compared by what they say: a note put in between, or lines of another width, does not turn every line after it into a change, and notes that only got new numbers are one change. A note that went to another page shows as removed on the one page and added on the other.
- In drawings, line widths and dash patterns that changed all over a page (it was printed or exported with other settings) are not listed line by line: a note above the list says on which pages. Where only some of the lines got another width, that is listed as a change.
- Two files at a time.

## Building it

You need Node.js 26.

```bash
npm ci
npm run dev        # development server
npm test           # the tests
npm run typecheck  # type check
npm run build      # static files in dist/, to serve from any web server
npm run preview    # serve the build, with its Content Security Policy
npm run fixtures   # make the PDFs used in testing
```

Every push and pull request runs the tests and the build on GitHub Actions, and the main branch is published on GitHub Pages.

| Folder | What is in it |
|---|---|
| `src/core` | The comparison itself: pure functions that run in a Web Worker and in Node |
| `src/engine` | pdf.js, behind the interface in `src/core/engine.ts` |
| `src/worker` | The Web Workers |
| `src/ui`, `src/viewer`, `src/state` | The interface |
| `src/i18n` | The interface text, one file per language |
| `scripts` | Scripts that make the test PDFs and copy pdf.js's data files |

## Licence

Apache License 2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). The built site includes `THIRD-PARTY-LICENSES.txt`, with the licences of the software it bundles (pdf.js, React, jsdiff, pixelmatch) and of pdf.js's data files.
