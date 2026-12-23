# ADR-322: Excel totals after an edit are worked out by our own small evaluator

- Status: Accepted
- Date: 2026-12-22

## Context

The convert worker edits a Word, Excel or PowerPoint file in place ([ADR-317](adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md)).
When a user changes a cell, every formula that reads it holds an old result. A file with old results shows wrong totals in
a preview, and a later conversion or comparison would copy them. Rebuilding the whole file with LibreOffice would lose
styles and charts and needs more memory than the server has.

So after an edit the worker must either save a correct result or save none. An empty total is better than a wrong one.

## Decision

- **We wrote a small evaluator** in `apps/claw-convert-worker/src/engines/office-edit/calculate/`. It reads the formula
  text and works it out. It has no library behind it and never runs a formula as code.
- **A result is saved only when it is certain.** The evaluator knows the operators, ranges, other sheets, plain names,
  shared formulas and a short list of functions. Anything else, and every cell that reads it, gets no result until Excel or
  LibreOffice opens the file. Converting or comparing such a file answers `formula_values`.
- **Each formula is worked out twice**, with and without floating point noise, and counts only when both agree. It is
  also first worked out on the file as it was before the edit, and must give the result saved there.
- **Three settings bound it** (`office-edit.maxCalculatedFormulas`, `office-edit.maxCalculationMs`,
  `office-edit.maxCalculationBytes`). At a limit the edit is still made and what was not reached has no result.
- **The file still asks Excel for a full calculation** when it is opened.
- The details of what is and is not calculated live in
  [`office-edit/CLAUDE.md`](../../apps/claw-convert-worker/src/engines/office-edit/CLAUDE.md).

## Options not taken

- **HyperFormula.** It is GPL, so linking it would put our own code under the GPL. The owner's licence
  ([ADR-316](adr-316-source-available-licence-and-visible-copyright.md)) needs our code to stay under its own terms.
- **fast-formula-parser.** It is no longer maintained, and it answers every formula, even one it cannot work out.
- **`@formulajs/formulajs`.** It has the functions but no parser, and it also never says "I am not sure".
- **Run LibreOffice on every edit.** It rewrites the file and costs memory the server does not have.
- **Leave the old results.** A wrong total that looks right is the worst outcome.

## Consequences

- We own a small piece of code and its tests. A new function needs a code change and a line in
  `scripts/qa/file-studio/fixtures/office-edit/formulas.json`, which holds Excel's documented answer where LibreOffice
  differs.
- The evaluator was checked against LibreOffice on 114 formulas, never against real Excel.
- Some totals stay empty until the file is opened in Excel. This is accepted. One formula that cannot be worked out still
  refuses a `formula_values` conversion.
- Chart caches are not updated.
- Because no third-party formula library is linked, nothing here adds a licence notice.
