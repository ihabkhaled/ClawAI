# Claw File Generation Service - Development Rules

## Service Overview

File generation microservice for the Claw platform. Converts LLM-generated text content into downloadable files (PDF, DOCX, CSV, HTML, Markdown, JSON, TXT). Runs on port 4013 with its own PostgreSQL database (claw_file_generations).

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
Controller -> Service -> Repository
                      -> FileExecutionManager -> Format Adapters (PDF, DOCX, CSV, HTML, MD, TXT, JSON)
```

## Owned Tables

- FileGeneration
- FileGenerationAsset
- FileGenerationEvent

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
- New scripts need a font in the image (`fonts-noto-*` in both Dockerfiles).
- **CSV cells always pass `csvSafeCell`** (formula injection), and XLSX cells are
  inline strings, never formulas. Zip paths from the model always pass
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
