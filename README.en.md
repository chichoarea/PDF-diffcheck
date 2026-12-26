<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/icon-dark.png"><img src=".github/icon.png" width="144" alt=""></picture></p>

<h1 align="center">PDF-diffcheck</h1>

<p align="center">Drop in the old and the new PDF of a drawing or a contract, and get a list of what's different.<br>It runs in your browser. Nothing to install, and your files aren't uploaded.</p>

<p align="center"><a href="https://chichoarea.github.io/PDF-diffcheck/"><img src=".github/open-en.svg" height="40" alt="Open in your browser"></a></p>

<p align="center">
<a href="README.md">日本語</a>　<b>English</b>　<a href="README.zh.md">中文</a>　<a href="LICENSE"><img align="absmiddle" src="https://img.shields.io/badge/license-Apache--2.0-1a63d1" alt="Apache License 2.0"></a>
</p>

![Two revisions of a floor plan compared: a door is checked against the old version, and items are marked off](.github/readme-en.gif)

<p align="center"><sub>Unchanged parts are grey. Changes are yellow, new things are green, and removed things are red. The old value is next to the new one, in red.</sub></p>

I made it because I wanted to find the changes right away.

## Drawings

<table>
<tr>
<td width="50%" valign="top"><img src=".github/readme-en-door.png" alt="A door in the old and the new plan, swinging in opposite directions"><br><b>A door that opens the other way</b><br>Old on the left, new on the right. 16 lines changed, but it's one item in the list.</td>
<td width="50%" valign="top"><img src=".github/readme-en-table.png" alt="A schedule of windows and doors where the quantity of W2 went from 5 to 6"><br><b>A quantity in a schedule</b><br>W2 went from 5 to 6. Tables are compared cell by cell.</td>
</tr>
<tr></tr>
<tr>
<td valign="top"><img src=".github/readme-en-note.png" alt="Notes where 100 mm became 120 mm and note 4 is new"><br><b>Notes</b><br>100 mm became 120 mm, and note 4 is new.</td>
<td valign="top"><img src=".github/readme-en-list.png" alt="The list, with what changed and where"><br><b>Where to look</b><br>Each item tells you the grid lines, the table or the note.</td>
</tr>
</table>

It doesn't matter if the plan was moved on the sheet or plotted at another scale, or if a sheet was added in the middle of the set.

On drawings, each change is listed under the number and title of its sheet. In a bound book without title blocks, you get the page number printed on the paper. If neither can be read, you only get the page number of the PDF.

Comparing two editions of a 175-page set of standard drawings took about 20 seconds on my Mac.

## Contracts and reports

Page breaks don't matter here. If someone adds a sentence and everything after it moves down, the text that only moved isn't listed.

![A building contract where the payment term went from 30 days to 60 days](.github/readme-en-document.png)

<p align="center"><sub>The red triangle is where a sentence was taken out.</sub></p>

## Draft the descriptions (optional)

"Draft text" at the top of the results writes three things for each item: what changed, how it was before, and how it is now. You can edit the text on the page, and it goes into the CSV.

![Drafting the descriptions: the tool writes seven, then an AI service is filled in and writes the other four](.github/readme-en-draft.gif)

<p align="center"><sub>This plan has 11 changes. The tool described 7 of them. Claude Sonnet 5.6 described the other 4, in about 7 seconds and for about $0.02.</sub></p>

### What the tool writes

On drawings, that's changed text and values, things that moved, and symbols that are in the legend of the same sheet. Press "Draft text", then the button under "Drafts by the tool". You don't need an API key, nothing is sent anywhere, and it's free.

### What the AI writes

If a shape isn't in a legend, the tool can tell which lines changed, but not what they are. "16 line segments changed" in the list above is really a door that now opens the other way. An AI looks at the old and the new picture and says so. In contracts and reports, all of the descriptions come from the AI.

1. Get an API key. Anthropic, OpenAI, Google, OpenRouter and a few others are in the list. For any other service with an OpenAI-compatible API, enter the URL yourself.
2. Press "Draft text" and fill in the URL, the key and the model. For drawings, pick a model that can read images.
3. Press "Start". You can go on reviewing in the meantime. The descriptions show up in the list as they're written.

Drafts the AI wasn't sure about are marked "check it", with a "?" in the list.

Pictures of the changed places, their text and position, and the sheet number and title go to the service you entered. The PDFs themselves are not sent. Your key isn't saved and is gone once you close the tab. The service bills you for what you use.

### Examples

**A machine part.** The AI described the keyway and the rounded edge, and the tool the change of fit.

![Drafts for a shaft holder: a keyway added to the bore, a chamfer changed to a radius, and a fit changed from P7 to H7](.github/readme-en-part.gif)

**An electrical plan.** The tool looks each symbol up in the legend. No AI here.

![Drafts for a lighting and power plan: a downlight replaced by an emergency light, a socket added, a data outlet removed](.github/readme-en-electric.gif)

**A member schedule.** You get the row and the column. No AI here either.

![Drafts for a schedule of steel members: a quantity changed, a row added and a row removed](.github/readme-en-members.gif)

**A contract.** The AI says what happened to the clause.

![Drafts for a building contract: the payment term, the cost of variations, and the defects period](.github/readme-en-contract.gif)

## How to use it

1. Open [the page](https://chichoarea.github.io/PDF-diffcheck/) and drop in both PDFs. If old and new are the wrong way round, press ⇄.
2. The tool works out whether they are drawings or documents and starts comparing. If it can't tell, it asks you. You can switch afterwards with "Drawings" and "Documents" at the top.
3. Go through the list on the right. Hold the space bar to see the old version, and press Ctrl+F (⌘F on a Mac) to find text on the pages. If red and green look alike to you, tick "Color-blind mode" in the list for other colors.
4. Mark items OK, Needs action or False alarm.
5. If you have to write a change history, press "Draft text" (see [Draft the descriptions](#draft-the-descriptions-optional)).
6. Press "Export" to save the list as a CSV, with the descriptions in it, and open it in Excel.

Your marks and the descriptions are gone once you close the tab. To carry on later, save the review record first (also under "Export"). Drop it in with the two PDFs next time, and everything is back.

## Limitations

It can miss things. Try it first on two files where you already know what changed.

- Desktop or laptop only, with the window at least 1280 pixels wide.
- Only tested in Chrome so far.
- Two files at a time. If every sheet is its own PDF, merge them first.
- No OCR. Scans are compared as images.
- In contracts and reports only the text is compared. If a chart was replaced, you won't see it.
- The tool can get drawings and documents wrong. When it has compared your files as documents, it says so above the list. Switch to "Drawings" if lines and pictures matter.
- Changes in tables without borders tend to show up as lots of small items.
- It can't export a marked-up PDF.

## Development

[![test](https://img.shields.io/github/actions/workflow/status/chichoarea/PDF-diffcheck/ci.yml?branch=main&label=test)](https://github.com/chichoarea/PDF-diffcheck/actions/workflows/ci.yml)

Needs Node.js 26.

```bash
npm ci
npm run dev
```

`npm run fixtures` generates sample PDFs, including the plan and the contract in the pictures. Neither is real.

## License

[Apache 2.0](LICENSE). Free, also for commercial use. If you only use it, there's nothing else to do.

If you publish or pass on something built from it, keep the name and link in [NOTICE](NOTICE). If you write about it, a link back here would be nice.

[Third-party licenses](https://chichoarea.github.io/PDF-diffcheck/THIRD-PARTY-LICENSES.txt)
