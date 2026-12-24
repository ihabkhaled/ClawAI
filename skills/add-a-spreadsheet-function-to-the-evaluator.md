---
name: add-a-spreadsheet-function-to-the-evaluator
summary: Teach the Excel evaluator of the convert worker one more function, only when its result is certain, and prove it against LibreOffice and Excel's documented answer.
task_keywords:
  [
    excel formula,
    spreadsheet function,
    office edit totals,
    calculate evaluator,
    formula result,
    formula_values,
    SUMIF,
    VLOOKUP,
    recalculate xlsx,
  ]
applies_to:
  [
    apps/claw-convert-worker/src/engines/office-edit/calculate,
    scripts/qa/file-studio/fixtures/office-edit,
  ]
required_rules: [76-business-and-operational-numbers-are-registry-settings, 22-testing-and-coverage]
required_context: [ai-context-pack]
affected_workspaces: [apps/claw-convert-worker]
required_tests:
  [
    the function worked out in a unit test,
    a wrong number of arguments gives no result,
    LibreOffice gives the same result on the real workbook,
    a case where Excel and LibreOffice differ is in the differs list,
  ]
required_docs:
  [
    apps/claw-convert-worker/src/engines/office-edit/CLAUDE.md,
    docs/13-adr/adr-322-excel-totals-after-an-edit-are-worked-out-by-our-own-small-evaluator.md,
  ]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Add a spreadsheet function to the evaluator

After an edit, the worker saves a result for a formula **only when it is certain**; otherwise the cell stays empty until Excel opens
the file ([ADR-322](../docs/13-adr/adr-322-excel-totals-after-an-edit-are-worked-out-by-our-own-small-evaluator.md)). Adding a function
widens what is worked out. A wrong result that looks right is worse than none, so the bar is "Excel gives exactly this".

Code: `apps/claw-convert-worker/src/engines/office-edit/calculate/`. No library: never add HyperFormula (GPL),
`fast-formula-parser` or `formulajs`.

## First: should it be added?

Add it only when all are true:

1. Its result does not depend on the reader's language, the clock, a random number, another file or a setting of the workbook.
2. Excel's documented answer is known for every input you will test, including empty cells, text, booleans and errors.
3. You can say what it does with a wrong number of arguments (`taking(least, most, work)` answers "unknown").

Otherwise leave it out. A formula the evaluator does not know has no result, and that is correct.

## The order

1. **Write the function** in `functions.utility.ts` (text, logic, lookup) or `totals.utility.ts` (adding up and counting). It is a
   `FormulaFunction`: `(args, run, evaluate) => Operand`. Read an argument with the helpers in `values.utility.ts` (`toNumber`,
   `toText`, `toCondition`). Where you are not sure, `return unknowable()`; where Excel gives an error, return that error.
2. **Register it** in `FUNCTIONS` in `functions.constants.ts`: `['NAME', taking(1, 2, yourFunction)]`. The numbers are the least and
   most arguments Excel accepts.
3. **Unit tests** in `__tests__/calculate.spec.ts`: the result, an empty cell, text, a boolean, a range, another sheet. Hostile
   shapes (a huge range, a circle, deep nesting) go in `calculate-attacks.spec.ts`. The three limits
   (`office-edit.maxCalculatedFormulas`, `maxCalculationMs`, `maxCalculationBytes`) already bound the work.
4. **The real-program check.** Add the formula to `scripts/qa/file-studio/fixtures/office-edit/formulas.json`:
   - `known`: the formula should be worked out and equal LibreOffice's answer;
   - `differs`: Excel and LibreOffice give different answers; write `{ "formula", "excel", "why" }` with **Excel's documented answer**;
   - `unknown`: the formula must stay empty.

   Then make the workbooks again (`make.py` beside it; its first lines hold the Docker command) and run
   `node scripts/qa/file-studio/run-worker-cases.mjs office-edit --image <worker image>`. LibreOffice works every saved result out from the
   edited file without its saved results, and the two must be equal (`cases/office-edit.formulas.mjs`).

5. **Docs**: the "Calculated" list in the engine's `CLAUDE.md`, and the sentence in the
   [service guide](../docs/04-backend/service-guide-convert-worker.md) if the list there changes.

## Traps

- **Floating point.** Each formula is worked out with and without floating point noise and counts only when both agree. A function
  that rounds must keep that behaviour; do not "fix" it with an epsilon.
- **Two programs, two answers.** LibreOffice is not Excel (`0^0`, `(-8)^(1/3)`, booleans in a range, `INDEX` outside its range). When
  they differ, trust the documentation, put the formula in `differs`, and leave the cell empty unless you are certain.
- **Texts that look like numbers** (`"1.5"`, `"1/2/2026"`) depend on the reader's language: they stay unknown.
- A test that needs the real program only runs in the image. Say "not run" if you did not run it.
