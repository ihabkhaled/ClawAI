# Claw File Generation Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

File generation microservice for the Claw platform. Renders new files from text, a spec or an owned source file, one renderer per `kind` (see "Kinds"). Runs on port 4013 with its own PostgreSQL database (claw_file_generations).

## Tech Stack

- **Runtime**: NestJS 10 with TypeScript (strict mode enabled)
- **Database**: PostgreSQL with Prisma ORM (claw_file_generations database, port 5449)
- **Cache**: Redis (ioredis)
- **Messaging**: RabbitMQ (amqplib)
- **Validation**: Zod (NOT class-validator, NOT class-transformer)
- **Auth**: JWT (jsonwebtoken) for token verification
- **Logging**: nestjs-pino / pino structured logging
- **Format Libraries**: pdfkit (PDF), docx (DOCX), csv-stringify (CSV), markdown-it (HTML)

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-file-generation-service`.

## Architecture

```
Controller -> Service -> Repository (the table is the queue)
Queue -> JobRunner -> FileRenderManager -> document adapters | niche-formats | visuals | project-bundle | document-translation
                   -> SharedFileOutputVerifier -> file-service (scan and store)
```

## Owned Tables

- FileGeneration
- FileGenerationAsset
- FileGenerationEvent
- TunableSetting, TunableSettingHistory

## Commands

```bash
npm run dev          # Start with hot reload
npm run build        # Production build
npm run typecheck    # TypeScript type check
npm run test         # Run unit tests
npm run migrate:dev  # Create and run migration
npm run prisma:generate  # Regenerate Prisma client
```

## Downloads and expiry (ADR-104)

- Users download only through `GET /file-generations/:id/assets/:assetId/download`
  (owner guard, streamed). Never return `storageKey` to a user; use
  `toGenerationView`.
- Assets expire after `FILE_ASSET_TTL_MS` (1 h). The 5-minute sweep deletes
  the bytes and keeps the row and text. `POST :id/rebuild` rebuilds them.
- **Schema changes need a migration.** This service ran without migrations
  until 2026-09-19, and production had no tables at all.

## Answer export and request bounds (ADR-105)

- `POST /file-generations/export` turns an answer the user already has into
  HTML, DOCX or PDF. It records `provider: 'EXPORT'` and calls no model.
- **The JSON body limit is `JSON_BODY_LIMIT_BYTES` (8 MB), not Express's
  100 kB.** Raising a DTO `.max()` means checking `http.constants.spec.ts`
  still passes (rules/11 §8). Under the old default, every file over about
  100k characters failed as a 500.
- `render-pdf` accepts `RENDER_PDF_MAX_CONTENT_CHARS` (600,000, Live exports with captions); the user export keeps
  its own smaller cap.
- The internal `generate` prompt must accept chat's whole message (100k). A
  `format` is one of `WRITABLE_FORMATS`, never a free string: the database enum also knows the formats of the next
  release (expand, then use), which this one can read but not make.

## Rendering (ADR-107)

- Every format is rendered from `parseMarkdownDocument`. Never add a converter
  that reads Markdown syntax itself.
- **PDF is Typst.** Answer text reaches the Typst source ONLY through
  `typstString` (a string literal). A new block or mark that writes text any
  other way is an injection hole; `document-render.spec.ts` compiles hostile
  input for real.
- New scripts need a font in the image (`fonts-noto-*` in both Dockerfiles). Emoji come from
  `fonts-noto-color-emoji`; mathematical operators are set in Noto Sans Math, because Noto Sans draws "≠" in two pieces.
- **CSV cells always pass `csvSafeCell`** of `@claw/shared-types` (formula injection), and XLSX cells are
  inline strings. The one formula written is `XLSX_PLAIN_FORMULA` (SUM, AVERAGE, MIN, MAX or COUNT over one range of
  the same sheet); never widen it without a hostile case in `xlsx-formula.spec.ts`. All ranges of one workbook together
  read at most `XLSX_FORMULA_READ_BUDGET_CELLS` cells (the conversion runs on the request thread); past it a formula
  stays text. Zip paths from the model always pass
  `safeBundlePath` (zip-slip). ADR-108.
- `parseMarkdownDocument` first runs `repairPipeTables`: a pipe table a model
  wrote without its `|---|` row gets one, or markdown-it reads it as a
  paragraph and the CSV is one column (ADR-119).

## Access (ADR-103)

- Every user route is owner-scoped:
  - `retryGenerationForUser` for retry;
  - `FileGenerationOwnerGuard` on `:id/events`, which refuses before a stream
    opens.
- `internal/file-generations/*` needs the service token (`ServiceTokenGuard`).
- `POST /api/v1/internal/file-generations/render-pdf` is stateless: body `{ content (1..600000 chars), title? (max 120) }`,
  returns `application/pdf` (`Cache-Control: private, no-store`), nothing stored, no generation row. A render failure is
  422 `PDF_RENDER_FAILED`. Caller: live-service history export (ADR-221).
- Never make a route `@Public()` here.

## Generation list and detail never carry the document (2026-11-29, rules/07 item 9)

`toGenerationView` drops `content` (up to 1M characters, fetched by the chat on every generation event),
and the list query `omit`s it. Internal reads by id still have it.

## Names and titles are trimmed with loops, never regexes (2026-11-29)

`filenameBase`, `safeDownloadFilename`, `safeSheetName` and `titleFromPrompt` trim with `trimChars` and
`trimEndChars` (`common/utilities/trim-chars.utility.ts`; the characters are in
`constants/name-trim.constants.ts` and `XLSX_SHEET_NAME_EDGE_CHARS`). They replaced `[...]+$` regexes, which
are quadratic on a long run that does not reach the end: one word of a 100,000-character prompt made of dots
took about 3.8 s, a 200,000-character name 17 to 22 s. The results are the same (`__tests__/linear-name-trims.spec.ts`
compares the four functions with the old code on 8,000 generated inputs each and times 200,000 hostile
characters). Do not put `x+$` or `^x+|x+$` back on a name, a title or a prompt.

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the one and only subscriber; extend it, never add a second).
It hard-deletes every `FileGeneration` row of that user id, which carries the prompt and the generated text, in batches
of 500 with a cap of 400 batches (a capped run throws so the retry resumes). Asset and event rows go with them
(`ON DELETE CASCADE`). The generated bytes are **not** in this service: they are file-service files owned by the same
user id, and file-service's own account purge removes them (ADR-266); an asset whose bytes the 1 h sweep already
deleted needs nothing more. Redis holds nothing per user. Nothing is kept. The same event id is re-published at +1h and
+24h (`round` 1 and 2); the handler is idempotent and finds nothing the second time. Any failure throws, so the broker
retries 3 times (5/10/15 s) and then dead-letters. Log lines carry the event id, round and counts, never the user id.

## A failed job says why (2026-12-22)

`describeGenerationFailure` (`utilities/generation-failure.utility.ts`) turns a failure into a stored code and a
user-safe message (store timeout, store failure, conversion). Add new failure causes there, never raw error text.

## No file made of nothing (ADR-315, 2026-12-22)

- `POST /internal/generate` refuses blank content and content that only repeats the prompt (`isEmptyOrPromptEcho`).
- `FileExecutionManager.convert` throws `UNSUPPORTED_FILE_FORMAT` for an unknown type. Never add a TXT fallback.

- **A workbook Excel can open**: a cell is cut at 32,767 characters, and row widths are found with a loop, never
  `Math.max(...rows)` (a long sheet overflows the stack). `linked-content-render.spec.ts` opens the produced files.

## Created files are complete, readable in any language, and capped (2026-12-22)

- Every adapter calls `assertCompleteContent` first: text with no visible character (`EMPTY_CONTENT`) or an answer cut
  inside a code block, table row, JSON value or quoted CSV cell (`CONTENT_TRUNCATED`) fails. Never save a half answer.
  Documents call `parseCompleteDocument`, which also refuses Markdown that shows nothing (a lone `---`).
- Direction is the majority of letters (`isRightToLeft`), per block, slide, sheet and table cell; code and links do not
  vote. Urdu PDFs use Nastaliq, and the language found by script picks the Chinese or Japanese form of a character.
- Short lines under each other stay lines and `<br>` is a line break, in every format (`keepWrittenLines`).
- A later paragraph of a numbered step has no number of its own, and a list goes on from the number it was written with.
- No text is lost to the layout: a table of 9 or more columns turns the page, slides split by measured height, a CSV
  holds every table of the answer, and a workbook keeps the text beside its tables on a last sheet.
- After any change to a builder run `scripts/qa/file-studio/created-files/run.mjs`: 99 files and 111 bad answers,
  opened and drawn by LibreOffice, Poppler, Chromium and Python readers. Look at the drawn sheets too.
- CSV with non-ASCII text starts with a BOM. XLSX turns locale numbers into numbers only when unambiguous.
- ZIP paths keep any script, drop bidi controls and `..`, and avoid Windows device names. Over a ZIP, sheet or
  slide cap the whole file is refused (`LIMIT_EXCEEDED`); nothing is dropped quietly. Heading-only slides stay.
- Limits and switches: `constants/file-render.settings.ts` (scope `filerender`).

## Security review of the renderers (2026-12-22)

- **A PDF is made in its own process** (`convertToPdf` goes through `renderInProcess`, the same child that draws pictures).
  Typst is synchronous native code: 50,000 combining accents took it to 5-8 GB inside the service, and no heap flag
  bounds that. The parent kills the child at `filerender.pdfTimeoutMs`, on abort, and when its real memory
  (`/proc` VmRSS) passes `filerender.pdfMaxProcessMb`; `filerender.pdfHeapMb` is its JavaScript heap. Never call Typst in
  the service process. `visuals/__tests__/render-process.spec.ts`.
- **A created web page loads nothing from another address.** A Markdown picture is written as its text (a remote one
  would tell its address what the reader opened, and a prompt-injected model can put the owner's data in that address),
  and the page carries `HTML_PAGE_POLICY` as a `Content-Security-Policy` meta tag. Links still pass markdown-it's
  validation (no `javascript:`, `data:`, `vbscript:`, `file:`). `__tests__/html-attacks.spec.ts`.
- Raw HTML in an answer stays escaped, and every other format already wrote a picture as its text.
- **No `push(...list)` on a list the answer sizes** (a link with 200,000 children, a list of 200,000 items in a deck or a
  workbook overflowed the stack: `RangeError`, not `LIMIT_EXCEEDED`). Loop. `__tests__/spread-attacks.spec.ts`.
- **A PDF through the render child costs about 190 ms more and 100 MB less in the service.** Measured in the real image
  (15 runs of a one-page report): 6 ms in the service before, 192 ms now (child start, Typst, fonts), the child peaks at
  98 MB. A 590,000-character answer (413 pages): 2.2 s before with the service holding 1.08 GB, 2.1 s now with the service
  at 236 MB and the child at 570 MB. Defaults: `filerender.pdfTimeoutMs` 120,000, `filerender.pdfHeapMb` 512,
  `filerender.pdfMaxProcessMb` 1,536; 50,000 accents are killed at 1.6 s.
- `scripts/qa/file-studio/created-files/run.mjs` bundles the render child beside the renderer (a PDF needs it).

## Kinds (2026-12-22)

`POST /internal/file-generations/generate` takes `format` and an optional `kind`; without one the format decides
(`DEFAULT_KIND_ORDER`). `KIND_FORMATS` (`constants/render-kind.constants.ts`) is the only list of what each renderer
writes, and a pair outside it is a 400: nothing falls back to TXT.

| Kind          | `content`                              | Also takes                                                     |
| ------------- | -------------------------------------- | -------------------------------------------------------------- |
| `DOCUMENT`    | Markdown, CSV, JSON or text            |                                                                |
| `NICHE`       | a JSON spec, Markdown, TXT, SRT or VTT | `contentFormat`, or `sourceFileId` in place of `content`       |
| `VISUAL`      | the picture spec                       | `sourceFileId`: the CSV of a chart                             |
| `PROJECT`     | the manifest                           | `project.batches` and options, `sourceFileId`: the ZIP to edit |
| `TRANSLATION` | text                                   | `targetLanguage`, `sourceFileId` in place of `content`         |

- The options are stored in `renderOptions`, so a retry runs the same work. They are never sent to a user.
- `SourceFileClient` checks the owner itself: file-service's internal routes answer any id.
- An expected failure is a `FileJobError` (code, numbers, and `info` such as the issues of a project). `errorParams`,
  `lossNotes` and `resultInfo` are on the row and hold codes and numbers, never the user's text.
- A translation spends tokens, so it is never rebuilt for free. chat-service settles the credit of its model calls;
  `JobTokenHolds` (over `createQuotaTokenMeter`) counts the token quota. Neither counts both.
- **The token hold of a translation is on the job's event log** (`tokenHold`, `tokensOpen`), written before auth-service
  is asked and before it settles. A planned stop aborts the translation and waits until its tokens are settled; after a
  crash the next attempt settles what is left, and the sweep does so for a finished job.
- **Every code a reader is told has a sentence in the app.** `reader-texts.spec.ts` compares the reasons, notes and limit
  units of this service with claw-frontend `file-reason.constants.ts`; the texts live only there. A limit refusal always
  carries `limit`, `got` and `what` (`LimitUnit`), or bytes would be shown as a bare number. A note that needs a value
  sends it beside the notes (`timeZoneUsed` with `resultInfo.timeZones`).
- A refused allowance answers `FILE_ALLOWANCE_EXHAUSTED` with `used`, `limit` and `window`: `HOUR` means too many failures
  this hour, not the daily limit.
- Bytes are sent to file-service with the asset's `expiresAt`, decided before they are stored. If this service dies before
  the asset row exists, file-service's daily retention sweep still removes them.
- Settings of all seven registries are hosted here: `GET|PUT|DELETE file-generations/admin/tunable-settings`
  (ADMIN role; reads need `ADMIN_SYSTEM_VIEW`, changes `ADMIN_SETTINGS_MANAGE`). No global `PermissionGuard` runs here,
  so a controller that uses `@RequirePermissions` brings the guard itself.

## The queue (S06)

- **The queue is the `file_generations` table.** `FileGenerationQueue` claims a QUEUED row with one conditional
  update, runs at most `filegen.maxConcurrentJobs` files per instance (pictures also under
  `visuals.maxConcurrentRenders`) and, beside them, `doctranslate.maxConcurrentJobs` translations, and `startedAt` fences the attempt: a job that was
  timed out or swept can never complete late (its stored bytes are deleted). Never set a status with a plain update.
- **A restart never leaves a job stuck.** A planned stop (SIGTERM) hands every running job back to the queue at once
  without using up an attempt, then the process exits by itself (`useProcessExit`: node is PID 1).
  After a kill, the sweep of any server requeues it once its time limit and
  `filegen.stuckJobGraceSeconds` have passed (450 s with the defaults, 300 of them for saving), at most `filegen.maxJobAttempts` times.
- The sweep also fails a job that waited too long and settles leftover reservations. Settings:
  `constants/file-generation.settings.ts`.
- **Allowance:** the caller reserves and passes `reservationId`; this service CONSUMEs only after the file verified
  and was stored, and RELEASEs on every failure. The hold is kept on the job's event log until it settles, and it is
  written in the same transaction as the job or its requeue, never beside it.
- **No room is not a failed file.** A job whose turn never came, or that the translator had no place for, RELEASEs with
  `reason: 'BUSY'`, which auth-service does not count as a failure. `turnedAway` is written on the hold first, so a later sweep
  still knows. A job that stopped a server before (`requeued`) did have a turn and counts. The same reason is used when the save
  was refused because the virus scanner of file-service was away in every try (`scannerNeverReached` in its 503, `withStoreRetries`);
  one try that ended any other way makes it a failed file.
- auth-service answers a reserve with `existing` and a settle with `settled`. `existing: CONSUMED` means the retry was
  already counted, so it runs without a hold; `settled: false` on a delivered file is logged ("not counted now").
- **Verification hook:** `FILE_OUTPUT_VERIFIER` (default `SharedFileOutputVerifier`, on `@claw/shared-output-verify`).
  What a model wrote is also judged as an answer; exports, link content and the other kinds are not. A crash is a failure.
- Retry only from FAILED, TIMED_OUT or CANCELLED, at most `filegen.maxRetries` times, and it reserves again.
  Rebuild only a file that was delivered once. `filegen.maxActiveJobsPerUser` bounds one user's exports, rebuilds and
  retries. The internal `generate` call is always queued: its text is already written and paid for.
- **One reservation, one job.** `generate` with a `reservationId` it already knows answers that job, unless it failed.
  `GET internal/file-generations/by-reservation/:reservationId?userId=` finds the job for a caller that lost the answer.
- **A retry reserves what the job was made under.** The caller names it in `reservationFeature` (`FILE_GENERATION` or
  `FILE_TRANSFORM`); it is stored with the hold. A hold without it counts as `FILE_GENERATION`.
- **Read the holds before the status that decides about them** (`allowance.open`), and settle only those: a retry can add
  its own hold in between.
- **One job, one slot.** A retry first gives back what the failed attempt still holds, or runs on it when auth does not
  answer. A settle consumes one hold and releases the others. A hold marked `delivered` is always consumed, and a retry of
  a file that was delivered once (its rebuild failed) takes no new slot.

## XML reading

Office XML is read with xmldom 0.9 (upgraded 2026-12-25). Hostile XML stays refused:
document type and entity tricks, and broken markup, never reach a parsed document.
Parse through `utilities/xml.utility.ts`, never with a new parser call.
