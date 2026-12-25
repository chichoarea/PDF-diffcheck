<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/icon-dark.png"><img src=".github/icon.png" width="144" alt=""></picture></p>

<h1 align="center">PDF-diffcheck</h1>

<p align="center">Drop in the old and the new PDF of a drawing or a contract, and get a list of what's different.<br>It runs in your browser. Nothing to install, and your files aren't uploaded.</p>

<p align="center"><a href="https://chichoarea.github.io/PDF-diffcheck/"><img src=".github/open-en.svg" height="40" alt="Open in your browser"></a></p>

<p align="center">
<a href="README.md">日本語</a>　<b>English</b>　<a href="README.zh.md">中文</a>　<a href="LICENSE"><img align="absmiddle" src="https://img.shields.io/badge/license-Apache--2.0-1a63d1" alt="Apache License 2.0"></a>
</p>

![Two revisions of a floor plan compared: a door is checked against the old version, and items are marked off](.github/readme-en.gif)

<p align="center"><sub>Unchanged parts are grey, changes have a blue box, and the old value is in red.</sub></p>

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

On drawings, each change is listed under the number and title of its sheet. In a bound book without title blocks, you get the page number printed on the paper. Where the tool cannot read them, it shows the page of the PDF only.

Two editions of a 175-page set of standard drawings took about 20 seconds on my Mac.

## Contracts and reports

Page breaks don't matter here. If someone adds a sentence and everything after it moves down, the text that only moved isn't listed.

![A building contract where the payment term went from 30 days to 60 days](.github/readme-en-document.png)

<p align="center"><sub>The red triangle is where a sentence was taken out.</sub></p>

## Draft the descriptions (optional)

Press "Draft text" at the top of the results to write what changed, what it was before and what it is now, for each item. You can edit the text on the page, and it goes into the CSV.

On drawings, the tool writes changed text and values, things that moved, and symbols explained in a legend on the same sheet. That is free, and nothing is sent anywhere.

If you have an API key for OpenAI, Anthropic, Google or a similar service, an AI can draft the rest. If you use it, pictures of the changed places, their text and position, and the sheet number and title go to the service you entered. The PDFs themselves are not sent. Your key isn't saved and is gone once you close the tab. The service charges you as usual.

These are drafts. Always check them against the drawing.

## How to use it

1. Open [the page](https://chichoarea.github.io/PDF-diffcheck/) and drop in both PDFs. If old and new are the wrong way round, press ⇄.
2. The tool works out whether they are drawings or documents and starts comparing. If it can't tell, it asks you. You can switch afterwards with "Drawings" and "Documents" at the top.
3. Go through the list on the right. Hold the space bar to see the old version.
4. Mark items OK or Needs action, and export the list as a CSV for Excel.

The marks are gone once you close the tab. To carry on later, export the review record. Drop it in with the two PDFs next time, and your marks are back.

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
