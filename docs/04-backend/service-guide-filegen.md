# Service Guide: claw-file-generation-service

## Overview

| Property    | Value                                |
| ----------- | ------------------------------------ |
| Port        | 4013                                 |
| Database    | PostgreSQL (`claw_file_generations`) |
| ORM         | Prisma 5.22                          |
| Env prefix  | `FILE_GENERATION_`                   |
| Nginx route | `/api/v1/file-generations`           |

The service renders text into finished files. Each file has a `kind` that picks its renderer: documents, niche formats,
pictures, project ZIPs and translations. The kinds, the job flow and the safety rules are in
[file-generation-architecture](../03-architecture/file-generation-architecture.md); the columns are in the
[database schema](../06-data/filegen-database-schema.md). It reads a user's existing file only as a source of text or data;
changing the file itself is the [convert worker](service-guide-convert-worker.md)'s work.

## Rendering

Every document format except TXT and MD is rendered from the same parsed document:
`parseMarkdownDocument` (markdown-it → typed blocks) in
`utilities/markdown-document.utility.ts` (ADR-107). A separator-less pipe table is repaired first (`repairPipeTables`, ADR-119).

| Format | How                                                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF    | Typst (`convertToPdf`, `utilities/typst-document.utility.ts`): every script, RTL, tables, code                                                              |
| DOCX   | docx 9 (`utilities/docx-document.utility.ts`): real runs, lists, tables, `bidi` paragraphs                                                                  |
| HTML   | markdown-it with `html: false`; a picture is written as its text; a policy meta tag loads nothing from another address; `<title>` and `dir` from the answer |
| CSV    | every Markdown table, stacked (csv-stringify); else pass-through / one column                                                                               |
| JSON   | valid JSON pretty-printed; else the first table as records; else `{ content }`                                                                              |
| MD/TXT | written as received                                                                                                                                         |
| XLSX   | one sheet per table, the other text on a last one; numbers stay numbers; never formulas                                                                     |
| PPTX   | one slide per heading                                                                                                                                       |
| ZIP    | the files of a fenced bundle, with cleaned paths                                                                                                            |

**Answer text enters Typst only as escaped string literals** (`typstString`),
so Typst code written in an answer is printed, never run. The compiler's
workspace is an empty temp directory. Fonts come from `fonts-noto-core`,
`fonts-noto-cjk` and `fonts-noto-color-emoji` in the image.

**A PDF is made in its own process** (the render child of `modules/visuals`), killed at `filerender.pdfTimeoutMs`, on abort, and
when its real memory passes `filerender.pdfMaxProcessMb`: Typst is synchronous native code, and a text of 50,000 combining
accents took it to 5-8 GB inside the service (security review, 2026-12-22).
Defaults: 120,000 ms, 512 MB heap, 1,536 MB in all. A one-page report takes about 190 ms in the child (6 ms in the
service before) and the child peaks at 98 MB; a 590,000-character answer takes 2.1 s with the service at 236 MB (1.08 GB
before). Four PDFs at once finish in 0.6 s (three small) and 2.8 s (one of 413 pages).

`scripts/qa/file-studio/created-files/run.mjs` makes 99 files in seven languages with the real builders
and output verifier, and judges them with outside readers and drawn pages.

The other kinds have their own notes beside the code: `modules/niche-formats`, `modules/visuals`,
`modules/project-bundle` and `modules/document-translation`.

## The plan's usage limit on a translation (REQ-QUOTA-001, 2026-12-24)

A translation holds tokens at auth before any model call. Auth refuses both a used-up day and the month's usage limit
with `reason: 'QUOTA_EXCEEDED'`; the second also carries `providerCostReached: true`. The job fails `PLAN_LIMIT` with
`errorParams.reason` `USAGE_LIMIT` (the screen shows the plan's usage-limit sentence) instead of `NO_ALLOWANCE` (tokens).
Before, both read as tokens. An older auth-service sends no flag and reads as `NO_ALLOWANCE`.

## API Endpoints

All under `/api/v1/file-generations` (checked against the controllers
2026-09-19; the old table listed create, status, download and delete routes
that do not exist). Users never create a generation directly: chat-service does,
over the internal route.

| Method | Path                          | Auth    | Description                                                                                                           |
| ------ | ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------- |
| GET    | /                             | Bearer  | List the caller's generations                                                                                         |
| POST   | /export                       | Bearer  | Export an answer as a file, no model (ADR-105)                                                                        |
| GET    | /:id                          | Bearer  | One generation with its assets (owner only)                                                                           |
| POST   | /:id/retry                    | Bearer  | Retry a failed generation (owner only)                                                                                |
| SSE    | /:id/events                   | owner   | Status stream; refused before it opens for others                                                                     |
| GET    | /:id/assets/:assetId/download | owner   | Streamed download (ADR-104)                                                                                           |
| POST   | /:id/rebuild                  | owner   | Rebuild expired bytes from the saved text (ADR-104)                                                                   |
| POST   | /internal/…/generate          | service | chat-service queues a file (body below)                                                                               |
| POST   | /internal/…/render-pdf        | service | live-service exports: PDF back, nothing stored                                                                        |
| GET    | /admin/tunable-settings       | ADMIN   | Settings of every renderer; `PUT` and `DELETE` a key (`ADMIN_SYSTEM_VIEW` to read, `ADMIN_SETTINGS_MANAGE` to change) |
| GET    | /internal/…/:id, …/:id/events | service | chat-service polls and streams                                                                                        |
| POST   | /internal/…/:id/retry         | service | chat-service retries                                                                                                  |

### Body of `generate`

`format` is required, and `content` unless a source file replaces it. Optional: `kind`, `contentFormat`, `sourceFileId`,
`targetLanguage`, `project`, `filename`, and `reservationId` (the daily slot the caller holds). A format the kind cannot
write is a 400. The options are stored with the job, so a retry does the same work, and they are never sent to a user.

## The queue

A job is a row, claimed once by one instance. The rules are in the
[service notes](../../apps/claw-file-generation-service/CLAUDE.md#the-queue-s06); the numbers are settings:

| Setting (`filegen.`)   | Default | What                                                      |
| ---------------------- | ------- | --------------------------------------------------------- |
| `maxConcurrentJobs`    | 2       | Files made at once per instance                           |
| `maxActiveJobsPerUser` | 5       | Exports, rebuilds and retries one user may have open      |
| `maxJobSeconds`        | 120     | Longest time to build one file                            |
| `storeAttemptSeconds`  | 120     | How long one try to save it waits for file-service        |
| `storeWaitSeconds`     | 300     | Longest time to save it, all tries included               |
| `storeRetrySeconds`    | 3       | Pause between two tries                                   |
| `stuckJobGraceSeconds` | 30      | Wait after both limits before a crashed job is requeued   |
| `maxJobAttempts`       | 2       | Runs of one job before it fails                           |
| `maxRetries`           | 3       | Times a user may retry a failed file                      |
| `maxQueueMinutes`      | 15      | Longest wait in the queue                                 |
| `queuePollSeconds`     | 5       | How often an idle instance looks                          |
| `assetTtlMinutes`      | 60      | How long the bytes are kept; the text stays for a rebuild |
| `verifyOutput`         | on      | Check every file before it is stored                      |

**Saving is tried again (2026-12-22).** No answer, 502, 503 and 504 are tried again until `storeWaitSeconds` is over, so a
restart of file-service or of its virus scanner does not fail finished work; any other answer fails the job at once. Every try
of one attempt carries the same `idempotencyKey`, so file-service keeps one copy even when it stored a try whose answer was
lost ([its guide](service-guide-file.md)).

The other groups on the same screen are `filerender.*`, `niche.*`, `visuals.*`, `project.*`, `doctranslate.*` and
`output.verify.*`. `GET /api/v1/metrics` has the queue and job series.

## Events

| Event                  | Direction | Consumers |
| ---------------------- | --------- | --------- |
| file.generated         | Publish   | audit     |
| file_generation.failed | Publish   | audit     |

## Key NPM Dependencies

- `@myriaddreamin/typst-ts-node-compiler` -- Typst typesetting for PDF (ADR-107)
- `docx` -- Microsoft Word DOCX generation
- `csv-stringify` -- CSV formatting from structured data
- `markdown-it` -- Markdown to HTML conversion

## Access and writers (ADR-103, 2026-09-19)

- `POST /file-generations/:id/retry` and `GET /file-generations/:id/events`
  are owner-only. The events stream is guarded before it opens, and the
  frontend uses the authenticated `connectSse`.
- `/internal/file-generations/*` needs `Authorization: Service <token>`.
- The content is written by the admin's FILE_WRITER models (Smart Router,
  Assistant models).

## Downloads, expiry and rebuild (ADR-104, 2026-09-19)

| Method | Route                                                   | Auth  | Notes                                                                              |
| ------ | ------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------- |
| GET    | `/api/v1/file-generations/:id/assets/:assetId/download` | owner | streamed; attachment, `private, no-store`, `nosniff`; 410 `FILE_EXPIRED` after 1 h |
| POST   | `/api/v1/file-generations/:id/rebuild`                  | owner | rebuilds from the saved text; the new asset gets a new hour                        |

The expiry sweep runs every 5 min and deletes bytes via file-service
`DELETE /api/v1/internal/files/:id?userId=` (service token, owner-checked).

## Answer export and request bounds (ADR-105, 2026-09-19)

| Method | Route                             | Auth   | Notes                                                                                            |
| ------ | --------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| POST   | `/api/v1/file-generations/export` | Bearer | `{content ≤ 200k, format: FileFormat, title? ≤ 120}` → `{generationId, status}`; no model called |

An export is a generation with `provider: 'EXPORT'`, `model: 'none'`. It costs
no tokens and downloads through the ADR-104 link. The chat builds `.md` and
`.txt` itself; every other format comes here (`EXPORT_FORMATS`).

| Bound                               | Value     | Why                                                                                              |
| ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------ |
| `GENERATE_MAX_PROMPT_CHARS`         | 100,000   | the prompt is the user's whole chat message; chat allows 100k (it was 4,000)                     |
| `GENERATE_MAX_CONTENT_CHARS`        | 1,000,000 | model-written content; a file writer answers in at most 32k tokens                               |
| `EXPORT_MAX_CONTENT_CHARS`          | 200,000   | one chat answer                                                                                  |
| `JSON_BODY_LIMIT_BYTES` (`main.ts`) | 8 MB      | holds every bound above at 6 bytes per char; `http.constants.spec.ts` fails if it stops doing so |

`GlobalExceptionFilter` passes body-parser's 400, 413 and 415 errors through
(`isClientHttpError`: an `Error` with `expose: true` and a 4xx `status`).
Everything else stays a 500 with a generic message.

## File names, titles and descriptions (ADR-109, 2026-09-19)

`enqueueGeneration` calls `deriveFileIdentity(content, prompt, format)`:

- the title is the writer's first heading, cleaned by `humanTitle`; without
  one, the request minus its filler;
- the description is the first paragraph, at most 240 characters;
- the filename is the title with only file-system-unsafe characters removed,
  in any script.

Both title and description are stored. Downloads send `filename=` (ASCII) plus
`filename*=UTF-8''…` (RFC 5987).

## Names that cannot fail a file (ADR-111, 2026-09-19)

- `cleanTitle` turns an export title into plain text: no control characters,
  no line breaks, no trailing `.pdf`.
- `filenameBase` then removes what file-service refuses: path and reserved
  characters, a run of dots (`Loading...`), and the dot before an executable
  extension (`setup.exe` becomes `setup exe`).
- Before this, such a title was stored raw, and the upload to file-service
  failed with a 422.
- Missing and foreign generations both answer 404 `FILE_GENERATION_NOT_FOUND`.

Security pass: `scripts/qa-lab/file-pentest.mjs` (31 cases). Model × format
quality: `scripts/qa-lab/file-model-matrix.mjs`. Both runbooks are in
`skills/run-the-file-model-matrix.md`.

## Names and titles are trimmed with loops (2026-11-29)

`filenameBase`, `safeDownloadFilename`, `safeSheetName` and `titleFromPrompt` trim their edge characters with
`trimChars` and `trimEndChars` instead of `[...]+$` regexes, which were quadratic on a long run that does not reach
the end (a 100,000-character prompt word of dots: about 3.8 s; a 200,000-character name: 17 to 22 s). The answers
are identical; the four functions are compared with the old code on 8,000 generated inputs each, and a
200,000-character hostile input now finishes in a few milliseconds.

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the one and only subscriber; extend it, never add a second).
It hard-deletes every `FileGeneration` row of that user id, which carries the prompt and the generated text, in batches
of 500 with a cap of 400 batches (a capped run throws so the retry resumes). Asset and event rows go with them
(`ON DELETE CASCADE`). The generated bytes are **not** in this service: they are file-service files owned by the same
user id, and file-service's own account purge removes them (ADR-266); an asset whose bytes the 1 h sweep already
deleted needs nothing more. Redis holds nothing per user. Nothing is kept. The same event id is re-published at +1h and
+24h (`round` 1 and 2); the handler is idempotent and finds nothing the second time. Any failure throws, so the broker
retries 3 times (5/10/15 s) and then dead-letters. Log lines carry the event id, round and counts, never the user id.

## No file made of nothing (ADR-315)

`POST /internal/generate` refuses blank content and content that only repeats the prompt, and an unknown format is
refused (`UNSUPPORTED_FILE_FORMAT`, 422) instead of being written as TXT.
