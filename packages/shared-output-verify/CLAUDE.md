# shared-output-verify

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

`verifyOutput(bytes, expected, limits, verifiers)`: whether a finished file may reach the user.
Call it after the build and before storing; write COMPLETED only on `ok`. It never throws (fail closed)
and never replaces the security scan (rules/73).

1. **Structure**: reopened by a parser that did not write it. `OUTPUT_VERIFIERS` (`verifiers.ts`) is the default
   and covers every format ClawAI makes; `text-formats.spec.ts` fails when a matrix row can make one without a
   verifier. DOC, XLS, PPT, ODP, HEIC, GZ and RAR have none on purpose: we never make them. They come only out of
   an archive or a link, and any format without a verifier is `UNSUPPORTED_FORMAT`.
   - Pictures, sound, video, tar and 7z: headers, sizes, checksums and offsets are followed to the end of the file, so
     a cut or padded one fails. Pixels and samples are not decoded here; the worker's engines do that with
     sharp and ffprobe.
   - A 7z checks its header checksums and packed streams. Its names are usually compressed, so they are not read.
2. **Substance**: not empty; for `origin: writer` also not cut off, a `CANNOT: <code>` refusal, leaked
   reasoning, wrapper JSON, an echo of the request or placeholders. No minimum length.
3. **Fidelity**: asked-for counts; for `origin: convert` rows, columns, pages, entry names and text coverage.

- Failures are `FileErrorCode.VERIFY_FAILED` with `check` (`VerifyCheck`), or `LIMIT_EXCEEDED`, `TIMEOUT`,
  `UNSUPPORTED_FORMAT`. A byte limit is thrown with `overLimit(limit, got, 'bytes')`, so the reader sees a file size. No file content or names in params or logs.
- Limits and switches: `verify.settings.ts`; the host registers them and passes `verifyLimitsFrom(read)`.
- A new format adds its verifier under `src/` and one line in `verifiers.ts`, with a sample a real program made
  (`__tests__/samples/`) and a cut copy that must fail.
- A count the format cannot show (pages of a DOCX, rows of a PDF) is unknown and is not compared.
- Large files are read in slices, so the host's event loop keeps turning and the timeout can fire. New verifiers use
  `utilities/turn.utility.ts`. Still one step each: a JSON file, and one XML part (about 1.7 s for 25 MB).
- pdf.js keeps its engine in `globalThis.pdfjsWorker`, and another copy in the process (pdf-parse) may have put an older
  one there. `documents/pdf-engine.ts` loads its own and puts the other back, so the order of imports does not matter.
- pdf.js reads CJK fonts that are not embedded through its own `cmaps/` folder: keep it in the service image.
- The writer system prompt must ask for `WRITER_CANNOT_MARKER`, or a plain-language refusal passes.
