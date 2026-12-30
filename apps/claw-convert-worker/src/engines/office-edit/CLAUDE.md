# office-edit engine (S24)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Changes an uploaded DOCX, XLSX or PPTX **in place**: no LibreOffice, no rebuild. Parts an edit does not
touch keep their bytes, so styles, images, masters and charts survive.

## Input

- `inputs[0]`: the document. `outputFormat` must equal its format (no ODT, DOC, XLS or PPT).
- `inputs[1]` (optional, format `json`): `{"operations":[...]}`, built by the host from the model's
  answer. Schema: `utilities/plan.schema.ts`.
- `ops` (shared contract): `pages` and `reorder` (slides), `metadata` with `keep: false`.

| Plan `kind`                                          | Works on   |
| ---------------------------------------------------- | ---------- |
| `replace_text` (across split runs, optional `slide`) | all three  |
| `set_paragraph`, `insert_after`, `delete_paragraph`  | docx, pptx |
| `append_table_row`                                   | docx, pptx |
| `set_cell` (value or allow-listed formula)           | xlsx       |
| `append_rows`, `freeze_panes`                        | xlsx       |
| `delete_rows`, `delete_columns`                      | xlsx       |

## DOCX to EPUB (`ebook/`)

One input, no ops, `outputFormat: epub`. The text is read again from `word/document.xml` and written as an EPUB 3.

- Chapters start at the highest heading level used more than once; a lone top heading or a Title is the book's name.
  The table of contents lists the chapters and the headings one level below. Word's printed one is dropped.
- Kept: headings, emphasis, links (http, https, mailto), lists with their numbers, tables with joined cells,
  footnotes, text boxes, PNG, JPEG, GIF and WebP pictures with their descriptions, right-to-left layout, language.
- A formula becomes text: powers stay raised, a fraction is `(a)/(b)`.
- Lost: fonts, colours, page layout, headers, footers (always the loss note `layout`). A chart, diagram or old
  Windows picture (EMF, WMF) leaves its description behind and the note `ebookPicturesLeftOut`.
- Deleted and hidden text and comments never reach the book. Macros, signatures and outside links do not matter
  here, because only text and pictures are read.

## Rules

- All or nothing: an op that matches nothing, or several paragraphs, makes no file.
- Refused: macros, ActiveX, OLE objects, DDE fields, external links other than hyperlinks, signed or
  encrypted files, DOCTYPE or non UTF-8 XML, zip bombs.
- Refused as `unsupported_structure` rather than damaged: appending under a range formula or into an
  Excel table, renaming a table column, overwriting a shared or array formula master, deleting a slide
  another slide links to, merged table rows, a cell hidden under a merged one.
- **A deleted row or column moves the rest up** (`utilities/delete-lines.utility.ts`): formulas on every sheet, names,
  charts, pictures, joined cells, rules, links, the filter and the frozen part follow
  (`utilities/moved-references.utility.ts`). `unsupported_structure` where that is not certain: a formula that reads the
  deleted cell by itself, an Excel table, comments, a pivot table, an array formula, `Jan:Dec!B2`.
- A lock with a password (`documentProtection`, `modifyVerifier`, `sheetProtection`) is kept:
  `PROTECTED_CONTENT`. Without a password Office lifts it for anybody, so the edit goes on.
- An anchor means the paragraph that is it, else the one that starts with it, else the one that holds it.
  Plain spaces and quotes also find the typographic ones.
- A typed new line or tab becomes a break or tab of the format. A paragraph that goes from English to Arabic
  (or back) turns its direction with it (`utilities/direction.utility.ts`); `replace_text` never turns one.
- What an edit adds repeats no paragraph id, bookmark, picture or header-row mark.
- A text box is changed twice: in the shape and in the `mc:Fallback` copy for older programs.
- **Stored formula results** that an edit may have changed are worked out again, on every sheet and down the
  chain, or taken out: an empty total is better than a wrong one. See below.
- In a date cell `2027-01-05` is stored as a date, and digits in a number cell as a number
  (`utilities/cell-look.utility.ts`). `007` stays text.
- Word for the web saves `word/document2.xml`: it is renamed to the usual name on the way in.
- A typed value is never a formula. New formulas pass `utilities/formula.utility.ts`.
- `office-edit-translations.ts` holds the reason texts (13 locales), keyed on `errorParams.reason`.

## Formula results (`calculate/`)

`utilities/stale-values.utility.ts` finds the formulas an edit may have changed and `calculate/` works them out.
A result is saved only when it is certain. Every other cell, and every cell that reads it, has none until Excel or
LibreOffice opens the file; converting or comparing such a file answers `formula_values`.

- **Own evaluator, no library** ([ADR-322](../../../../../docs/13-adr/adr-322-excel-totals-after-an-edit-are-worked-out-by-our-own-small-evaluator.md)).
  HyperFormula is GPL, `fast-formula-parser` is no longer maintained, and `@formulajs/formulajs` has no parser. None of them
  says "I am not sure". Nothing here runs a formula as code.
- **Calculated**: `+ - * / ^ % &`, comparisons, ranges, other sheets, plain names, shared formulas, `SUM AVERAGE MIN MAX
COUNT COUNTA ROUND ROUNDUP ROUNDDOWN ABS IF IFERROR AND OR NOT SUMIF(S) COUNTIF(S) AVERAGEIF(S) SUMPRODUCT INDEX`,
  exact `VLOOKUP` and `MATCH`, `LEFT RIGHT MID LEN TRIM UPPER LOWER CONCAT CONCATENATE` (`functions.constants.ts`).
- **Never calculated**: other functions, `NOW`, `RAND` and the like, arrays, data tables, `{1,2}` lists, table and 3-D
  references, other files, names that move or name a formula, circles. A workbook set to manual calculation, to "precision as
  displayed" or to Lotus rules is left alone.
- **Not certain, so no result**: which of two texts sorts first, a decimal or a boolean turned into text (it depends on the
  reader's language), text such as `"1.5"` or `"1/2/2026"` used as a number, approximate lookups, and a rounding
  that floating point noise decides (`ROUND(0.7*1.15,2)`).
- **Two arithmetics.** Excel hides floating point noise in ways it does not document. Each formula is worked out with
  and without that noise, and counts only when both agree. Results are written with 15 digits.
- **Checked on the file itself.** The same formula is first worked out on the workbook before the edit. If that is not
  the result saved there, the formula has no result. XlsxWriter saves a 0 everywhere and asks for a full calculation: such
  results are not believed, and all formulas are worked out. `calcCompleted="0"` marks the files we wrote ourselves.
- Every edited workbook still asks for a full calculation when it is opened.
- **Bounds**: `office-edit.maxCalculatedFormulas` (0 switches it off), `maxCalculationMs`, `maxCalculationBytes`. At a limit the
  edit is still made; what was not reached has no result. Chains of cells use no call stack.
- LibreOffice is not Excel: `0^0`, `(-8)^(1/3)`, `Sales!C5^-1` for a zero, booleans in a range, `"*"` over numbers and an
  `INDEX` outside its range differ. The list `differs` in `scripts/qa/file-studio/fixtures/office-edit/formulas.json` holds
  Excel's documented answer for each.

## Safety checks and bounds (security review 2026-12-22)

Tests: `__tests__/package-attacks.spec.ts`, `calculate-attacks.spec.ts`, `ebook-attacks.spec.ts`.

- **A package is judged by what it says, not by its file names** (`utilities/package.utility.ts`). `[Content_Types].xml` is
  parsed, so `macro&#69;nabled`, a UTF-16 list and Excel 4 macro sheets are caught (`UNSAFE_CONTENT_TYPE_PATTERN`). A
  relationship whose `Type` is a macro, ActiveX, OLE, control, external link, query, connection or web extension is refused
  wherever the part sits (`UNSAFE_RELATIONSHIP_PATTERN`); `.rels` names are matched without case. The package's own
  `officeDocument` relationship must point to the usual main part, else `SOURCE_CORRUPT` (no decoy main part).
- **Fields (DDE, `INSTR`) are looked for in every XML part of a DOCX**, UTF-16 too; an XML part that cannot be read as text is
  refused, not skipped. INCLUDETEXT, INCLUDEPICTURE, LINK, `WEBSERVICE()` and `file:` hyperlinks are NOT refused (real
  documents use them, the engine never follows them): a decision, not an oversight. `__tests__/linked-content.spec.ts`
  proves it: no engine source imports a network or process module, and an edit of a file holding each of the three opens
  no connection and leaves them as written.
- **The evaluator is bounded on every path, not only on cell reads.** Each reference of a formula is made lazily and ticks
  the clock; names are used once; `Run.hold` caps the values a formula keeps (`MAX_HELD_VALUES`) so `SUMPRODUCT(A:A,B:B,...)`
  and a thousand `COUNTIFS` ranges end in "not sure"; result text counts against `maxCalculationBytes` (`UPPER` of a
  32,000 character cell over 50,000 rows); comparing texts ticks by length; `AND`/`OR` never spread a range into
  `push(...)`; a run of `%` is capped at `MAX_NESTING`. A new function that holds a range, builds text or
  loops over arguments must go through `run.hold`/`run.tick`/the byte budget, with a case in `calculate-attacks.spec.ts`.
- **Finding the stale formulas** (`stale-values.utility.ts`) is bounded by `MAX_SEARCH_STEPS` and `MAX_KEPT_REFERENCES`;
  past them a formula counts as changed (no saved result), never an endless search. `rangesOn` keeps its `(?<!')` look-behind.
- **E-book**: each footnote is written once and later marks only link to it (a note that mentions itself, or note 2 that
  mentions note 3 twice, was exponential); style chains are worked out once; only the first 9 list levels count; a link
  longer than 2083 characters is dropped.

## Test it for real

`node scripts/qa/file-studio/run-worker-cases.mjs office-edit --image <worker image>` (repo root) sends the jobs of
`scripts/qa/file-studio/cases/office-edit*.mjs` to a real worker, then LibreOffice, python-docx and openpyxl open
every output again. It covers mail merge and comparing Office files too. For formulas, LibreOffice works every result out from the
edited file without its saved results, and the two must be equal (`office-edit.formulas.mjs`). A new function needs a line in
`formulas.json`; `make.py` beside it makes the workbooks again.
