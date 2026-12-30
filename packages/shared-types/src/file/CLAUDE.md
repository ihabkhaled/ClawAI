# Shared file contract (build plan section 2)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../rules/65-akinator-runs-on-every-change.md)).**

The one contract for file work: `FileIntent` (actions, handles, typed ops), `FileErrorCode`, the capability
matrix and the `FileEngine` interface every converter implements. No runtime dependencies.

- **Matrix:** one file per engine in `matrix/`; the first match wins (order in `matrix/index.ts`). A pair that
  is not listed is refused. Pass `source` and `ops` to `findFileCapability` whenever they are known, the deployed
  engines as `enabled`, and `engine` to ask one engine (`ocr` for a scan, `image` for a QR code). The worker's
  `engines/__tests__/matrix.spec.ts` fails when a row and `supports()` disagree.
- **Heavy video engines:** `motion` and `assemble` have `explicit` JSON to MP4 rows (`matrix/compose.ts`): no chat message reaches them by a format pair, only file-service's compose route that names the engine.
- **Provenance:** a file made from others carries `inheritProvenance` of its sources.
- **Formats:** `FileIntent.outputFormats` stays `string[]`; resolve `same` first, then read it with
  `resolveFileFormat`. A new format needs an entry in `FILE_FORMAT_FAMILY`.
- **Engines:** `ok: true` only for reopened, verified outputs. Limits come from registry settings (rules/76).
- **CSV cells:** every CSV or TSV writer passes each text cell through `csvSafeCell`. Never a second pattern: a copy
  is how full-width signs and hidden characters got through once.
- **Errors:** add a code to `FileErrorCode`, never a second list; clients translate it in 13 locales.
