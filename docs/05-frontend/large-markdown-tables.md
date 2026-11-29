# Large markdown tables

**Date:** 2026-11-29. **Code:** `apps/claw-frontend/src/utilities/markdown-table-*.utility.ts`.

## Why

`remark-gfm` uses micromark, whose `EditMap.add` searches its list of edits linearly. Parsing a table is therefore
quadratic in the number of cells, counted over the whole document. A 100,000-character Thread article could hold a
table that froze the reader's tab, and the server render, for about 30 seconds.

Measured on a developer desktop with `react-markdown` and `remark-gfm` (a phone is several times slower):

| Input                            | Time   |
| -------------------------------- | ------ |
| 2,000 cells (10 x 200)           | 75 ms  |
| 4,000 cells (10 x 400)           | 170 ms |
| 5,000 cells (10 x 500)           | 270 ms |
| 10,000 cells (10 x 1,000)        | 1.7 s  |
| 20,000 cells (10 x 2,000)        | 5.6 s  |
| 15,000 rows, 1 column            | 7.6 s  |
| 800 tables of 5 x 5              | 16.7 s |
| 100,000-character line, no table | 40 ms  |

## What happens

`shortenMarkdownTables` runs before the parser, in one pass over the lines.

| Limit                        | Value                                           |
| ---------------------------- | ----------------------------------------------- |
| Body rows in one table       | 500                                             |
| Columns in one table         | 50                                              |
| Table budget in one document | 5,000 units: 1 per cell, 1 per row, 3 per table |
| Notes in one document        | 20                                              |

- The budget keeps drawn tables to about 4,500 cells. A full 500-row table of 8 columns fits (4,512 units).
- Rows and tables cost units because they cost parser work: a budget of cells alone still let 4,000 one-column
  tables with no rows through, which took 5.9 s.
- A cell is the larger of what a row writes and what it draws: short rows are padded to the header width, and long
  rows are parsed even though the extra cells are not drawn.
- A table within the limits is not touched. A document with no oversized table is returned as the same string.
- An oversized table keeps its first rows and columns. A note under it says how much is shown and offers the full
  table as `table.csv`, built in the browser when the reader asks for it.
- When the document's budget is spent, a later table is replaced by the note alone.
- After 20 notes, later tables join the 20th note's download, and that note changes to the count-free wording.
- A row that only had cells past the header width is trimmed with no note: those cells were never drawn.

## After the cut

Thread article server render, 2026-11-29, same desktop, React production build, inputs capped at 100,000
characters:

| Input                                      | Render        |
| ------------------------------------------ | ------------- |
| 20,000 columns                             | 43 ms         |
| 15,000 rows                                | 87 ms         |
| 800 tables of 5 x 5                        | 580 ms        |
| 4,000 header-only tables                   | 540 ms        |
| Largest documents inside the limits        | 260 to 490 ms |
| The same with 100,000 formatted characters | 1.1 s         |

The scan itself takes under 40 ms at 100,000 characters and about 100 to 240 ms at 1 MB.

## CSV safety

Every cell is quoted and quotes are doubled, so a spreadsheet that splits on `;` cannot start a new cell inside
one. A cell starting with `=`, `+`, `-`, `@`, a tab, a carriage return or a full-width form of those signs gets a
leading apostrophe. A plain signed number such as `-5` or `-12,5` is left as written. Markdown inside a cell
(`**bold**`, links) stays as written.

## Code is never cut

Fenced blocks (including one still streaming), indented code and raw HTML blocks are left alone. To know where
they are, the scan models quotes, lists, footnote definitions, fences and HTML blocks, plus micromark behaviour
that differs from a plain reading of CommonMark. The model is checked against the real parser:

- `markdown-table-limit.parser.test.ts` builds seeded random documents and fails if the parser draws a table past
  the limits, or if a fenced document is changed.

## Known edges

- The model is checked by random testing, not proven. A construct the generator never builds could still reach the
  parser uncut. The result would be the old slow render, not wrong content.
- When a table inside a quote or list is cut and unindented lines follow it with no blank line, the blank line added
  before the note changes how micromark reads those lines. Without the cut it reads them as plain lazy text. Seen
  only with tables, HTML tags and fences stacked on those lines.
- The budget is per document, which in chat and on a shared chat means per message. A shared chat of many
  near-limit messages still adds their times together.
- A public shared chat shortens tables on the whole message and applies its 40,000-character cap after, so a
  table's download is complete. Text past the cap is still dropped, and the page says so. The scan therefore
  runs over the whole stored message (linear: about 100 to 240 ms at 1 MB), and a shortened table's full text
  travels to the browser for the download. Thread articles are stored at 100,000 characters at most.
