# Mail merge engine

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

A template plus a table gives one document per row, one combined document, or a ZIP of them.

- **Inputs:** exactly two, in either order. Template: DOCX, TXT, MD, HTML. Table: CSV, TSV, XLSX, JSON
  (array of flat objects).
- **Ops:** `MAIL_MERGE` first. Add `MERGE` for one combined document; `SHEETS` picks the XLSX sheet.
- **Output:** the template's format, or `zip` (use it when rows exceed `maxOutputFiles`).
- **Fields:** `{{Column}}`, `«Column»` and Word `MERGEFIELD`. Case, spaces and `_` do not matter.
  HTML is read with a browser's tag and quote rules; a field in a tag, comment, script or style is refused.
  Word rules (`IF`, `NEXT`, `SKIPIF`, a formula around a `MERGEFIELD`) are refused (`field_rule`): only Word can work
  out their result.
- **All or listed:** a bad row is listed in `missed` (`errorParams.row`, 1-based); a combined document
  fails instead. An unknown `{{field}}` fails the whole job. Over a limit refuses with the numbers.
- **Values:** as the sheet shows them: a day without its midnight, a time without a day, `0.3` for a stored
  `0.30000000000000004`. CSV text stays letter for letter (`007`).
- **Reuses:** CSV and XLSX readers from `../data`, package and XML handling from `../office-edit`.
- **Limits:** `mailMergeSettings` (`@claw/shared-convert`), sent with the job. No PDF output: that needs office conversion, which is deferred.
  PDF form filling is the `pdf` engine's job.
- **Placeholders are counted every time they stand** in a Word template (`maxPlaceholders`), not once per name: one name
  repeated a million times used to pass (security review 2026-12-22, test in `mail-merge.engine.spec.ts`).
