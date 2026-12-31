# visuals (file studio, slice S21)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Diagrams and charts drawn by code from a small JSON **VisualSpec**, to SVG, PNG and PDF. The model writes only
the spec (words, numbers, enums); it never writes SVG, Typst or layout. A `VISUAL` job draws it (`FileRenderManager`).

| Path                                 | What                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `utilities/visual-render.utility.ts` | `renderVisual(specJson, { formats, csv })`: several formats at once, all or none                                                                  |
| `schema/visual-spec.schema.ts`       | Types: flowchart (also org, tree, architecture, state, ER), mindmap, timeline, chart (bar, stacked_bar, line, area, pie, donut, scatter), barcode |
| `settings/visuals.settings.ts`       | Every limit and switch (`visuals.*`)                                                                                                              |
| `visuals-translations.ts`            | The two footnotes, 13 locales                                                                                                                     |
| `render/`                            | One child process per render: clean environment, heap cap, killed on timeout or abort                                                             |

Scatter places points by the number in the `category` column (named categories stay evenly spaced). "1.500" is read by
what its column proves, then by the file (a semicolon file groups with dots), else the row is left out and counted.

Flowchart arrows are led around boxes; an arrow and its answer get their own lanes, a box may point to itself, and
labels are drawn last. Numbers follow `locale` with Latin digits; an axis is shortened ("1.2M") from
`AXIS_SHORT_FROM`, bar labels stay exact. A right-to-left title mirrors places only: Typst's `start` turns by itself.

`barcode`: EAN-13, EAN-8, UPC-A and Code 128 (printable ASCII). A 12 or 13 digit number with a wrong check digit is
refused (`barcode`), never drawn as something else; `format` names a kind. QR codes are drawn by claw-convert-worker (`engines/image/qr.utility.ts`).

Rules: words reach Typst only as string literals (`typst-scene.utility.ts`); chart numbers from a file are read and
aggregated by code (`table` names columns), and must come from a complete extraction; numbers typed into the spec
carry an "illustrative" footnote unless `dataOrigin` is `user`; over a limit refuses with the number; the output is
reopened before success. Failures are a `FileErrorCode` with `errorParams.check` (`VisualCheck`).

Not built: ITF, GS1-128 and Data Matrix codes, gantt, sequence, venn, funnel, pyramid, histogram, XLSX input, editable `.mmd`/`.dot` export, dark or
transparent theme, uploaded SVG conversion. Licences: `THIRD_PARTY_NOTICES.md`.

Tests: `npx vitest run src/modules/visuals --maxWorkers=1`. Real files, opened by other programs: `node scripts/qa/file-studio/niche/run.mjs [--only <text>] [--out <dir>]`
(cases in `scripts/qa/file-studio/cases/niche.mjs`). Look at the pictures: overlaps pass every structural check.

The render child (`render/render-process.utility.ts`) is also what makes a PDF of a created document (`file-generation/adapters/pdf.adapter.ts`). It is killed at `visuals.renderTimeoutMs`, on abort, and when its real memory passes `visuals.renderMaxProcessMb` (a PDF has its own `filerender.pdf*` settings). Native Typst and resvg memory is not bounded by `--max-old-space-size`: only that poll bounds it.
