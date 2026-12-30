# PDF engine (slice S19)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Merge (named order), extract/delete pages, reorder, rotate, split every N, add/remove a password, compression,
page numbers, a text watermark, form filling (mail merge), PDF to PNG/JPG/TXT. `qpdf` and poppler do the work; `pdf-lib` sanitises,
stamps and fills.

- Every job is rebuilt: inputs are opened into plain copies, scripts, automatic actions, `Launch`/`SubmitForm`,
  non-web links, embedded files, media annotations and XFA are removed, then qpdf rewrites the file so nothing
  unreferenced survives. Outputs are reopened and checked before success.
- Author/device metadata is removed unless a `METADATA` op says keep.
- Passwords are the user's own, never guessed, passed in `0600` files, never as arguments. A file with owner
  restrictions needs the owner password (`PROTECTED_CONTENT`).
- Ops run in order. `SPLIT` and `MAIL_MERGE` are the last page step. Two or more PDFs need `MERGE`.
- Forms: `MAIL_MERGE` must be the first op; `inputs[0]` is the form, `inputs[1]` a JSON object/list or CSV of
  `field: value`. XFA refused. The built-in font has Latin only: a value in any other script is drawn as a picture
  over the field (`pdf-form-value.utility.ts`) and stays in the field as text, so a viewer that redraws it uses its
  own font.
- Compression: `quality: high` (or none) never touches a picture. `medium`, `low` and `targetBytes` shrink and
  re-encode photos too, say so with the `quality` loss note, and are kept only when they save
  `convert.pdf.compress.minSavingPercent`. A target that cannot be met is refused, never delivered larger.
- A photo is handed to sharp only when it starts as a JPEG: called one, a drawing would reach sharp's SVG reader.
- `PAGE_NUMBERS` (`start`) stand at the bottom as the page is seen, turned pages too. `WATERMARK` (`text`, one line,
  any script) runs across the page over its content; the text under it stays selectable.
- Text comes out in reading order, right-to-left lines included.
- `errorParams.reason` values: `pdf-reason.enum.ts`, messages in `pdf-translations.ts`.
- Not done: flatten, signature warning, images to PDF (image engine). A file whose index is broken is repaired only
  when its objects are readable; one that keeps them in compressed object streams is refused as unreadable.
- Jobs to run against a real worker: `scripts/qa/file-studio/cases/pdf.mjs` (`run-worker-cases.mjs pdf`).

The real-binary tests are skipped where `qpdf` and `pdftoppm` are missing (Windows, CI host); run them in a
container that has `qpdf`, `poppler-utils` and `util-linux`.
