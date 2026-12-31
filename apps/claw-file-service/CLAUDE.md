# Claw File Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

This is the File microservice for the Claw platform. It owns file upload, storage, and chunking.

## Ownership

- **Files**: Upload, list, get, delete operations for user files
- **File Chunks**: Chunked file content for processing and retrieval

## Tech Details

- **Port**: 4006
- **Database**: PostgreSQL (`claw_files`)
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Tables Owned

- `files`
- `file_chunks`
- `transcription_platform_costs` — speech-to-text calls the platform paid for that no user was
  charged (2026-12-01, "What the platform pays for" below). Append only; no user, file or text.
- `published_artifacts` — coding-agent published pages (F025). Public read is always
  text/plain + CSP sandbox; never return 404/405/501 for a publish refusal (the
  extension reads those as "route missing"). See `docs/04-backend/service-guide-file.md`.

## A row can be 100 MB (2026-11-29)

A plain text upload is stored whole twice: base64 in `content`, the full text in `extractedText`
(up to 50 MB; parsed documents up to 20M characters). Pick the narrowest read:

| Need                                | Read                                   |
| ----------------------------------- | -------------------------------------- |
| a list page                         | `findAll` (no bytes, no text)          |
| name, type, size, owner, status     | `findById(id, { metadataOnly: true })` |
| the text, not the bytes             | `findRowById`                          |
| whether it keeps a stored copy      | `hasStoredContent`                     |
| the stored bytes                    | `findStoredContent`                    |
| bytes, text and every chunk at once | `findById(id)`                         |

A list or detail that needs the audio or video "still processing" status asks `findPlaceholderIds`:
the database checks the marker and no text leaves it.

## Every path that holds a whole file is bounded (2026-11-30)

A new route or job that holds file bytes, a row's text, an ffmpeg child or an archive on tmpfs takes a
bound from `common/utilities/whole-file-memory-budget.utility.ts`; the numbers and their measurements are
in `whole-file-memory.constants.ts`. Nothing is refused, only delayed, and every wait has a limit.

| Path                                                                                  | Bound                                                  |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| upload completion, extraction, `upload-internal`, `store-image` / `-audio` / `-video` | `wholeFileMemoryBudget` (64 MiB)                       |
| `GET /internal/files/:id/content`                                                     | `contentReadBudget` (64 MiB), held until sent          |
| any request body declaring 8 MiB or more                                              | `requestBodyBudget` (96 MiB), BEFORE the body parser   |
| uploaded archive expansion                                                            | `archiveExpansionSlots` (1); nested ones run inside it |
| on-demand video frames                                                                | `videoFrameSlots` (2)                                  |

- **Content bytes are encoded from the stored file** (`sendJsonWithBase64Field`), never loaded from
  `files.content`. The column is read only when the disk copy cannot be opened. A row with no column
  (an archive child) still answers `content: null`.
- **A video workspace copies the stored file** (`copyStoredFile`); `content` is the fallback.
- **Keep the order:** a holder of any bound may wait for `wholeFileMemoryBudget`; nothing holding
  that one may wait for another, or they lock each other.
- **A send that holds a budget must end when the reader leaves.** `sendJsonWithBase64Field` destroys the
  source on `close`; without it an idle read keeps the place for ever.
- **A cached resource caches its promise.** The OCR pool was cached after it was built, so images
  arriving together each built one (8 workers, 1,657 MiB from a 236 KB image).
- **Compose caps this container at 6 GiB** (dev and prod). Measurements, what the bounds do not cover
  and why 6: `docs/04-backend/service-guide-file.md` → "What else holds a whole file" and "The container
  memory limit".

## The one thing that surprises everyone here

**`files.content` is base64 of the original bytes. `files.extractedText` is the
text a model reads. They are not the same field and never were.**

Handing `content` to a text model is how this service spent months making every
provider reply _"I can't read the attached file"_ — the model was paraphrasing
the placeholder chat-service emitted, not refusing. Before you touch anything in
the attachment path, read
[ADR-095](../../docs/13-adr/adr-095-attachment-text-extraction-pipeline.md).

Four rules follow from it:

- **Extraction is started by `FilesService.startExtraction`, unawaited.** If you
  add a third upload entry point, it must call it too. A row created without it
  sits at PENDING forever and keeps the file-list poller alive. A path that
  deliberately starts none (generated media, `store-image`, the share copy) must
  store `ingestionStatus: COMPLETED`. `store-image` takes an optional `expiresAt`: the row's
  `retentionExpiresAt` is the earlier of it and the user's plan, so bytes whose maker died are still swept. An optional
  `idempotencyKey` makes the row id (user, key and bytes): a repeated store answers the first file. Never make that id random again.
- **`ingestionStatus` is load-bearing.** `PENDING`/`PROCESSING` means "not yet",
  never "empty". A reader that treats an unfinished row as a blank file
  reintroduces the original bug in a new place.
- **Write the text and the terminal status in one call** — `saveExtractionResult`.
  A COMPLETED row with no text is a state no reader can interpret.
- **Never bulk-migrate rows to PENDING.** Nothing reprocesses history, so they
  would stay PENDING forever, and the file list polls a 4.2 MB endpoint while any
  row is unfinished. Legacy rows heal one at a time, on use.

Every archive this service opens is bounded. `archive-policy.utility.ts` holds
the expand-to-disk rules, applied by BOTH engines — `zip-extraction.utility.ts`
(node-stream-zip, ZIP) and `seven-zip-extraction.utility.ts` (7-Zip WASM, every
other format); `ooxml-parser.utility.ts` guards the in-memory XLSX and PPTX
path; DOCX, on upload and on extract-text, goes through `extractTextFromDocxBounded`
(mammoth is gone). An `.xlsx` is a ZIP and is user input. Do not add another way to open an
archive without bounds of its own. PDF text extraction (upload and `/files/extract-text`, both via
`extractTextFromPdf`) is bounded since 2026-11-02: `PDF_TEXT_MAX_PAGES` = 500 (page count read first
with `parser.getInfo()`; later pages are never parsed; the text ends with `[Text cut: the document has
N pages, only the first 500 were read]`; an explicit range is clamped to 500) and `PDF_TEXT_TIMEOUT_MS`
= 60_000 for the whole extraction (`PdfExtractionTimeoutError`, `PDF_EXTRACTION_TIMEOUT`, HTTP 422,
calls `parser.destroy()`). `DOCUMENT_TEXT_MAX_CHARS` (1,000,000) caps joined and per-page text
(`capDocumentText`). Honest limit: pdfjs cannot be cancelled mid-parse, so the budget stops waiting and
frees the request, but a parse that spins synchronously keeps its thread until it yields. No live
crafted-PDF check and no controller-level 422 test yet. ODT/ODS/ODP have no reader.
**A PDF never reaches the database with a NUL, and never fails with a database sentence (2026-12-03):** Postgres
refuses 0x00 in text (22021), so `extractPdfText` strips it (`stripNulCharacters`, also OCR text); a zero-byte PDF ends
`FAILED` `PDF_EMPTY: ...` before parsing; a Prisma refusal on a PDF ends `PDF_TEXT_NOT_STORED: ...` and its chunks are
deleted (`describeProcessingFailure`, PDF only; other types keep their message). The code is the `extractionError`
prefix (`PdfExtractionFailureCode`); keep codes there, never a raw library or database text. A locked PDF (RC4 or AES-256) ends
`FAILED` `PDF_PASSWORD_PROTECTED: ...` through the same detector as `/files/extract-text` (`isPdfPasswordError`), never "No password given".

## ClamAV: retried to a deadline, then fail closed (2026-09-25)

Every scan goes through ONE `ClamavClient` (`src/infrastructure/clamav/`,
`@Global` `ClamavModule`). `common/utilities/clamav-scanner.utility.ts` is the
wire protocol only (INSTREAM, PING); never open a clamd socket anywhere else.

- **Transient socket errors are retried**, bounded exponential backoff, until
  `CLAMAV_SCAN_DEADLINE_MS` (90 s — a restarted clamd needs ~60 s to load its
  database). Then the scan is `ClamScanOutcome.UNAVAILABLE` and the upload
  **fails closed**: 503 `ANTIVIRUS_UNAVAILABLE`, host-free message. An
  unscanned file is never stored.
- `ANTIVIRUS_UNAVAILABLE` is thrown only when the scanner is the SOLE failing
  check (`FileSecurityCheckResult.antivirusUnavailable`). A file that also fails
  magic bytes / blocklist is still `FILE_SECURITY_CHECK_FAILED`.
- **Never log or return the socket `message`** — Node puts the container IP in
  it. Log `clamErrorCode(error)`.
- After a scan exhausts the deadline, scans for the next 30 s try once
  (`CLAMAV_FAIL_FAST_WINDOW_MS`), so archive expansion cannot stack deadlines.
- `/api/v1/health` PINGs clamd (2 s) and reports `services.clamav`
  (`up`/`down`/`disabled`). clamd down is `degraded` with HTTP 200 — never let it
  fail the container healthcheck; restarting file-service does not fix clamd.
  health-service reads that key for the "Antivirus scanner" status component.
- The same answer has `services.convertWorker` (`ConvertWorkerHealthClient`, 2 s, only this service can reach the worker):
  `disabled` while `convert.enabled` is off, `down` is `degraded` with HTTP 200. The service starts and runs without the worker.
- nginx `/api/v1/files` `proxy_read_timeout 150s` must stay above the deadline.
- **The reply `…OK` is read as clean, so clamd's own config is part of this contract** (ADR-262): the `clamav` service is
  pinned by digest and mounts `infra/clamav-fileservice/clamd.conf` (limits 2147483647, `AlertExceedsMax yes`); clamd skips an
  archive member above `MaxFileSize` and still says `OK` otherwise. `Heuristics.Limits.Exceeded… FOUND` is a refusal
  (`INFECTED`, 422), an `ERROR` reply is `UNEXPECTED`: keep `interpret` that way. A streaming scan of a very large file must
  also lift `CLAMAV_SCAN_SOCKET_TIMEOUT_MS` (30 s of silence). Guard: `tools/__tests__/clamav-fileservice-config.test.mjs`.
  A release that changes the `clamav` compose block or `infra/clamav-fileservice` recreates that one service first, alone
  (`ensure_clamav_current` in `scripts/deploy-prod.sh`); never widen it to another service of the databases file.

Runbook: [`runbook-clamav-unreachable.md`](../../docs/11-runbooks/runbook-clamav-unreachable.md) ·
rule: [`rules/18`](../../rules/18-error-handling-and-reliability.md) item 9.

## Every byte path is scanned (2026-12-03, ADR-262, rule 73)

Every byte anyone can hand this service goes through `FileSecurityManager.runAllChecks` (filename, magic bytes, archive
shape, ClamAV) BEFORE any parser, workspace, ffprobe, ffmpeg, hold, provider or storage. The verdict becomes an HTTP refusal in
ONE place, `throwIfSecurityRefused` (`common/utilities/security-verdict.utility.ts`): **422 `FILE_SECURITY_CHECK_FAILED`** with
reason codes, or **503 `ANTIVIRUS_UNAVAILABLE`** when the scanner is the sole failing check. Never write a second mapping.

| Entry point                                                     | Scan site (before what)                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /files/upload`, `upload/chunked/:id/complete`             | `FilesService.prepareUpload` -> `runSecurityChecks` (before storage); chunked: once, on the assembled file  |
| `POST /internal/files/upload-internal`                          | `createInternalFile` -> `runSecurityChecks`                                                                 |
| `store-image`, `store-generated-audio`, `store-generated-video` | `storeSiblingBytes` -> `runSecurityChecks` (`store-image` body is zod-validated)                            |
| archive entries                                                 | `ZipExpansionManager.onboardSingleEntry` -> `runAllChecks` per entry                                        |
| `POST /files/extract-text`                                      | `FilesService.extractText` -> `runSecurityChecks`, inside `wholeFileMemoryBudget`, before pdfjs/OOXML/RTF   |
| `POST /files/transcribe-text`                                   | `TranscriptionReadManager.read` -> `security.assertClean`, before the size gates, ffprobe, hold, provider   |
| `POST /internal/files/transcribe-media`                         | `TranscriptionMediaManager.prepare` -> `scanRefusal`, before ffprobe, ffmpeg, provider                      |
| `POST /internal/files/transcribe-chunk`                         | `TranscriptionChunkManager.transcribe` -> `security.assertClean`, before the length probe and provider      |
| `POST /artifacts`                                               | `ArtifactsService.assertScanned` (after the NUL check), before the row is written                           |
| `POST /internal/files/scan` (service token)                     | `FilesService.scanBytes` -> `runSecurityChecks`; stores nothing                                             |
| `POST /internal/files/transform` (service token)                | `TransformSourceManager` -> `assertClean` before the worker sees a byte; `storeDerivedFile` for each output |

- **Routes that store nothing scan under a neutral name** (`byte-scan.constants.ts`: `document.pdf`, `recording.mp3`,
  `chunk.audio`, `artifact.txt`), never the caller's: it can be a path or a link and is not stored. The type is what the
  magic-byte check judges (`recordingScanTarget`, `EXTRACT_TEXT_SCAN_MIME_BY_EXTENSION`). A live chunk's type loses its
  parameters (`audio/wav`); a type the audio check does not know is refused.
- **`transcribe-media` never throws a refusal**: it answers `200 REFUSED` with reason `REJECTED` or `SCANNER_UNAVAILABLE` and
  `costMicroUsd: 0` (its caller books a thrown error as a possibly billed call).
- **`POST /internal/files/scan` is a contract other services code against** (plugin-service, workspace-service,
  live-service): body `{ filename <= 255, mimeType <= 127, contentBase64 }` (strict), at most **15,000,000 bytes decoded** (bigger: 413 `SCAN_PAYLOAD_TOO_LARGE`, before any decode; the 75 MB parser in `main.ts` admits the ~21 MB body), answer
  `200 { clean: true }` or the upload's 422/503. Service-token guard like every `/internal/files` route; nginx never routes
  `/api/v1/internal/`. Change it only with every caller in the same change.
- **`POST /internal/files/scan-stream` is the scan for a recording over 15 MB (2026-12-03, ADR-262 addendum F3).** Raw
  `application/octet-stream`, `Content-Length` = `x-scan-size`, `x-scan-media-class` `video`|`audio`, at most 1,600,000,000 bytes
  (`SCAN_STREAM_MAX_BYTES`, below libclamav's 2,147,483,645), service token, never at the edge. `ScanStreamService.scan` ->
  `FileSecurityManager.runMediaStreamChecks` (first 8 KiB must be a container of the class and not an archive; the filename and
  bomb checks do not apply to a media container) -> `ClamavClient.scanStream` (`sendInstreamStream`, the one clamd protocol file).
  Constant memory, nothing on disk, **no retry** (503 `ANTIVIRUS_UNAVAILABLE`, the caller resends), 2 at once (503 `SCAN_BUSY`,
  `Retry-After: 15`, never queued), deadline 10 min (`CLAMAV_STREAM_DEADLINE_MS`), 60 s idle while sending, a disconnect aborts
  the clamd socket. Its timeouts are its own: `CLAMAV_SCAN_SOCKET_TIMEOUT_MS` (30 s) is for small files and was not raised.
  Never log a name, byte, signature or clamd reply. `main.ts` uses `applyBodyParsing`: the JSON parser and the request-body
  budget skip this path only. Change the route only with live-service in the same change.
- **The refusal body carries `reasonCodes: string[]`** (additive, `FileSecurityRefusalException` + `GlobalExceptionFilter`): the stable
  names of the checks that failed, `filename_validation`, `magic_bytes`, `zip_bomb_detection`, `antivirus_scan`, each followed by its
  reason name without detail (`dangerous_extension`, `double_extension_attack`, `mime_magic_mismatch`, `invalid_characters`, ...);
  a 503 carries `["antivirus_unavailable"]` (and the body `scannerNeverReached: true` when no try connected, on `/api/v1/internal/` routes only: to a user it would tell whether their file reached the scanner). Never a signature name, file name or content, in the codes or in the `message` (a found threat reads `antivirus_scan: infected`, an unreadable reply `antivirus_scan: unexpected_response`; the signature stays in the log) (the antivirus check contributes
  its name only, except an unreadable scanner reply, which is `antivirus_unexpected_response` instead: see the 2026-12-03 section
  below; an Office package refusal adds `ooxml_package`). The English `message` is unchanged and is not for clients to parse: read `code` and `reasonCodes`.
  `transcribe-media` has no such body (it answers `200 REFUSED` with `reason`).
- **A scan failure is never logged with the file's name, bytes or link** (rule 73). Log type and size.
- **Chunked staging is bounded before the scan**: a chunk that takes the staged bytes over the declared size is 413
  `CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE`; a user with `file.chunkedUploadMaxOpenSessionsPerUser` open sessions (default and ceiling
  10, lower-only) gets 429 `CHUNKED_UPLOAD_TOO_MANY_SESSIONS`.
- **Production refuses `CLAMAV_ENABLED=false`** (`assertAntivirusEnabledInProduction` in `AppConfig.validate`). Never set it
  in a compose file, installer, workflow or `.env.example`.
- **A new route that takes bytes** is a row here, a row in `context/upload-entry-points.md`, an entry in the guard
  `tools/__tests__/upload-entry-points-scanned.test.mjs` and a case in `modules/files/__tests__/every-byte-path-scanned.spec.ts`
  (the real route, a fake clamd, FOUND and scanner-down refused, no parser or provider called).
  Runbook: [`skills/add-an-upload-path.md`](../../skills/add-an-upload-path.md).

## `purpose` keeps an image mask out of the library (2026-12-11)

`POST /files/upload` takes `purpose: 'IMAGE_MASK'` (PNG, at most 4 MB). `buildWhereClause` lists
`LIBRARY` rows only. Reads by id never filter on it, and the upload is scanned like any other: the
column changes what is listed, nothing else. A new owner-facing list of files must filter the same
way. Details: `docs/04-backend/service-guide-file.md` → "Image masks are not library files".

## Stale PENDING rows, orphaned owners, reload grace (2026-12-12)

- `FileRetentionSweeperManager.reapStalePending` settles a row PENDING for 6 h (`STALE_PENDING_TIMEOUT_MS`): an archive ends
  FAILED (`EXTRACTION_NEVER_STARTED_MESSAGE`), anything else COMPLETED with no text (read on first use by `healLegacyRowIfNeeded`).
  `FilesService.startExtraction` ends the row FAILED when the job throws outside `processFile` (`failIfUnfinished`). A new route
  that stores a row and starts no job must still store `COMPLETED` itself.
- `OrphanOwnerSweeperManager` (account-deletion) hands an owner that auth-service says is gone (404 only) to the ordinary account
  purge, 20 owners an hour. Never remove a file by any other path.
- A password retry reuses existing entries by `archivePath` (`zip-expansion-password-retry-real.spec.ts` proves it with real
  encrypted ZIPs). Keep that spec when touching `findAlreadyExtracted`.
- ClamAV reload: `ClamavClient.ping` reads up for `CLAMAV_HEALTH_GRACE_MS` after a PONG and `scanStream` retries a connection never
  made for `CLAMAV_STREAM_RECONNECT_GRACE_MS`. Scans never consult the health reading and still fail closed. Every scan is counted in
  `claw_file_antivirus_scans_total{outcome}`.

## One way to remove a file (2026-12-03)

`FileRemovalManager.removeTree` removes the file AND every row extracted from it (nested archives
too): disk bytes, chunks, row, one event each. Never delete a row or a blob anywhere else, and never
link an archive entry with anything but `FilesRepository.createExtractedChild` (it refuses an archive
that is gone or being removed, so a running expansion leaves no orphan). A removal first sets
`retention_expires_at` to 1970, so the daily sweep finishes one that failed half way. Details:
`docs/04-backend/service-guide-file.md` → "Removing a file".

**A deleted account gets no new row (ADR-266).** Create rows for a user only through the repository
methods that call `isOwnerDeleted` in their transaction (`create`, `createExtractedChild`, the
published-page create); they return `null` for a deleted account, and the caller removes the bytes
and throws `AccountDeletedError`. Details: the service guide → "Deleting an account".
The purge removes nothing until auth-service's identity route answers 404 `ENTITY_NOT_FOUND`, and a
deletion the database refuses waits in `FILE_STORAGE_PATH/.pending-deletions/`.
**The same event comes again (2026-12-12):** auth re-publishes it at +1 h and +24 h (`round` 1 and 2, same `eventId`).
`DeletedAccountsRepository.record` must stay a no-op for a repeat of an open deletion and must reopen a completed one
(`round > 0`); do not make a repeat an error. Stored names carry no owner, so a per-user disk sweep is not possible.

## Converting and editing files, and where a file came from (2026-12-22)

- `modules/file-transform` is the only caller of claw-convert-worker (its own CLAUDE.md). Never add a second one, and never
  store a file made from a user's file with `createInternalFile`: `storeDerivedFile` keeps the bytes as they are and verifies them.
- `files.provenance` says where a file came from; null is an ordinary upload. Everything made from a file **inherits** it
  (`provenanceToKeep`, `inheritProvenance`): archive entries, re-packs, conversions, share copies. A value that cannot be read counts
  as `platform`. Media from a platform never gets a public copy.
- live-service sends `provenance` on both of its routes. A file the user asked to **have** goes to `store-generated-audio` /
  `-video`: no job, ever. With origin `platform` the row also gets `LINK_STORED_ONLY_TEXT`, because a video row without a text is
  read on the user's credit the first time a message opens it. A link the user asked **about** goes to `upload-internal` and is read.
  There is no "skip processing" flag: the route decides.

## Opening and re-packing from chat (ADR-312, 2026-12-22)

chat-service calls `GET internal/files/:id/archive-state` and `POST internal/files/:id/archive-operation`
(`FilesArchiveInternalController`, `ServiceTokenGuard`; another user's file is 404).
`ArchiveOperationService` answers with an `ArchiveResultCode`; `ArchiveRepackManager` copies the stored children into
tmpfs staging (inside `archiveExpansionSlots`) and writes a ZIP (default) or a 7z, AES-256 with a password.
Only those two are written (`ARCHIVE_OUTPUT_KINDS`); RAR and others answer `OUTPUT_FORMAT_UNSUPPORTED`.
`windowsCompatible` makes a ZipCrypto ZIP, reported as `weakEncryption`. 7z uses `-mx=1`: packing blocks the loop.
`EXTRACT` with no lock and no format hands back the children themselves (`output` and `output.others`), up to
`file.archive.looseMaxFiles`. `UNLOCK` with `withFiles` lists them, so chat can work on one ("the csv in it as excel").
RAR input tests use real archives in `common/utilities/__tests__/__fixtures__/rar/` (ISC, see its LICENSE).

- Passwords are engine arguments only: never logged, stored, returned or put in an event.
- The output is not re-scanned: it holds only children that passed `runAllChecks`. Never add other bytes to it.
- ClamAV unreachable refuses before extracting. A wrong password here does not spend the dialog's 3 attempts.
- ZIP passwords are printable ASCII; the engine refuses others (`NEW_PASSWORD_UNSUPPORTED`). A 7z takes any.
- All limits are `file.archive.*` settings (`file.settings.ts`), not env vars.

## An archive's text is its manifest (2026-09-23)

An attached archive (`.zip`, and since A2 every format below) reaches the model through its own `extractedText`, which
`ZipExpansionManager` fills with the **archive manifest**
(`utilities/archive-manifest.utility.ts`): an untrusted-content guard, the file
tree with a status per entry, and the children's text packed into
`ARCHIVE_MANIFEST_MAX_CHARS` (= chat-service `MAX_FILE_CONTENT_LENGTH`; change
both together). chat-service has no zip special case and needs none.

- **Children live in `FILE_STORAGE_PATH`**, never in `ZIP_TEMP_EXTRACTION_PATH`
  (tmpfs staging, removed in a `finally`). A path outside the storage root is
  refused by `readFile`, and tmpfs does not survive a restart.
- **The staging tmpfs belongs to uid 1001 in prod compose** (`uid=1001,gid=1001`);
  root-owned, every archive failed on `mkdir`. Anything that can throw after the row
  is PROCESSING sits inside a `try` that ends it FAILED.
- **The upload DTOs never check the MIME allowlist.** `FilesService.validateMimeType`
  does, so the refusal carries `INVALID_MIME_TYPE`.
- **Children have `content = null`.** Read `extractedText`; `archivePath` holds
  the path inside the archive, `filename` only the basename.
- **Recurse through `ZipExpansionManager`, not `processFile`.** `processFile`
  starts a fresh depth-1 context with a fresh byte budget, which is how nesting
  limits used to be unenforced.
- **Encrypted entries are skipped, not fatal** (`ARCHIVE_ENCRYPTED`). All
  encrypted → FAILED, but the manifest still says why. A 7z/RAR that encrypts
  its own file list fails with `ARCHIVE_ENCRYPTED` at listing time.

## The in-chat password prompt (batch A3, 2026-09-24)

An `ARCHIVE_ENCRYPTED` archive is not a dead end: `FileArchiveController.
submitPassword` (`POST /files/:id/archive-password`, DTO in
`dto/archive-password.dto.ts`) re-runs extraction with a password the user
typed in chat. The chain is `ArchiveEntriesService.submitPassword` →
`ZipExpansionManager.expandArchive(file, undefined, password, attempts)` →
`validateAndExtractArchive`, ending at the SAME `ArchiveExtractionOptions.password`
argument decision 6 of ADR-114 already named. In a ZIP (ZipCrypto and AES) the encrypted
entries are decrypted by 7-Zip and the plain ones stay on node-stream-zip (7-Zip cannot
select a non-UTF-8 name). A right password now actually
decrypts the entries (`archive-policy.utility.ts`'s `skipReason` only skips an
`encrypted` entry when NO password was supplied for this attempt) — before
this batch an encrypted entry stayed `SKIPPED_ENCRYPTED` even with a correct
password, because nothing routed one down that far.

- **Bounded: `ARCHIVE_PASSWORD_MAX_ATTEMPTS = 3`**
  (`zip-expansion.constants.ts`). The count lives in the archive's own
  `extractionMetadata.passwordAttempts` (the existing JSON column — no
  migration). `ArchiveEntriesService.submitPassword` checks the cap BEFORE
  calling the manager, so a 4th attempt never reaches 7-Zip.
- **Only a password problem is a wrong password.** `rejectFailedRun` reports
  `ARCHIVE_ENCRYPTED` only when 7-Zip says "wrong password" (or throws while listing an
  encrypted file list). It spends an attempt and leaves the row as it was; a partly
  encrypted archive answers 400 `ARCHIVE_WRONG_PASSWORD`.
- **A retry the server could not carry out** (staging, full disk, damaged data) answers 503
  `ARCHIVE_STAGING_FAILED`, counts nothing and leaves the row as it was
  (`ZipExpansionManager.refuseUncheckedRetry`). A refusal of unlocked content (bomb,
  traversal) still ends it `FAILED` and counts.
- **One submission per archive at a time** (`KeyedQueue`, one replica): without it
  simultaneous calls all read the same attempt count.
- **A retry reuses existing entries** (matched by `archivePath`); never create them again.
- **The password is never logged, stored beyond the attempt count, or put in
  an event.** `req.body.password` is redacted by the pino logger config in
  `app.module.ts`; every `BusinessException` message this flow throws is a
  static string; `FileArchiveExpandedPayload`/`FileFailedPayload` never had a
  password field. Tests in `zip-expansion.manager.spec.ts` and
  `archive-entries.service.spec.ts` serialize the actual mock call arguments
  and assert the string is absent — not a code-review claim.
- **The frontend dialog shipped the same day, as a follow-up batch.** The
  distinct "encrypted" status (`ArchiveRejectionReason.Encrypted`) came from
  A2; the password prompt itself
  (`apps/claw-frontend/src/components/files/archive/archive-password-dialog.tsx`,
  following `MediaRecordingConsentDialog`'s pattern) now calls this endpoint.
  Detail: `apps/claw-frontend/CLAUDE.md` → "The in-chat archive password
  prompt (batch A3)".

Addendum: [ADR-114](../../docs/13-adr/adr-114-seven-zip-wasm-for-every-archive-format.md)
§"batch A3" · Runbook: [`skills/add-an-archive-format.md`](../../skills/add-an-archive-format.md).

Details: `docs/04-backend/service-guide-file.md` → "ZIP archive expansion",
ADR-053 amendment.

## Every archive format, and what an upload IS (batch A2, ADR-114)

7z, RAR4/5, tar, and gzip/bzip2/xz (plus `.tgz`/`.tbz2`/`.txz`) get the zip
treatment through **7-Zip compiled to WASM** (`7z-wasm`). ZIP stays on
node-stream-zip. `archive-extraction.utility.ts` picks the engine from the
bytes.

- **`seven-zip.utility.ts` is the only importer of `7z-wasm`, and
  `file-type-detection.utility.ts` the only importer of `file-type`** (rules/13).
  No native addon: Smart App Control blocks unsigned `.node` files on the dev box.
- **Magic bytes, not labels.** `resolveUploadMimeType` runs before the security
  checks on both upload paths. An archive sent as `application/octet-stream` is
  stored under its real archive MIME and expanded; a declared archive MIME the
  bytes contradict is rejected. Adding an archive MIME means updating
  `ARCHIVE_MIME_ACCEPTED_FORMATS`, `ALLOWED_MIME_TYPES` (a spec checks they
  agree), and chat-service `EXTRACTABLE_DOCUMENT_MIME_EXACT`.
- **Order is the guarantee on the 7-Zip path:** list (bounded) → validate → plan
  → extract only the planned names → measure what landed. Never extract first.
- **Links never extract, and a file may not share a path with one.** 7-Zip
  extracts by name, so a tar with a symlink `x` and a file `x` would write the
  file through the link. `rejectLinkShadowing` refuses that archive; keep it.
- **Streams (gz/bz2/xz) are bounded while writing**, by the size cap and the
  ratio limit together. Their headers carry no size worth trusting.
- **`password` in `ArchiveExtractionOptions` is for batch A3.** It reaches the
  engine as an argument only — never log it, store it, or echo it in an error.
- **The engine is synchronous** (blocks the event loop ≈ 0.7 s per 100 MB).
  Moving it to a worker thread is the known follow-up.

Runbook for adding a format: [`skills/add-an-archive-format.md`](../../skills/add-an-archive-format.md).

## The production image defaults to `nestjs` (ADR-246)

`Dockerfile` ends `USER nestjs`. Production compose starts this service with `user: '0:0'` for one reason:
`docker-entrypoint.prod.sh` repairs the upload volume's ownership, then drops to `nestjs` with `runuser` before
Node starts. Started without root it skips the repair and exits with a message when the volume is not writable.
Keep both halves together. Dependencies come from `package-lock.json` with development packages left out
([rules/72](../../rules/72-production-images-install-from-the-lockfile.md)): anything the code imports, lazy
imports included, must be in `dependencies`. The image has no `npm`.

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-file-service`.

## Commands

The standard commands are in the baseline; the Prisma ones for this service:

```bash
npm run migrate          # Run migrations (production)
npm run migrate:dev      # Create + run migration (dev)
npm run prisma:generate  # Regenerate Prisma client
```

## Audio is transcribed here, not elsewhere

An audio upload is stored with `extractedText = "[Audio file: x.mp3]"`, then a
`FILE_TRANSCRIBE_REQUESTED` job is published with `publishConfirmed` and
consumed by this service's own `TranscriptionManager`.

It stays in-service because `extractedText` has exactly one writer —
`FilesRepository.saveExtractionResult` — and no endpoint writes it from
outside. Two writers for one column is the thing being avoided.

Three behaviours worth knowing before changing it:

- **No capable connector is a refusal.** `FILE_TRANSCRIBE_FAILED` is published
  and `extractionError` says why. A transcript is never invented.
- **A failed transcription keeps the row `COMPLETED`.** The file was already
  usable; losing the attachment because an optional enrichment failed is worse
  than having no transcript.
- **The publish happens after `saveExtractionResult`, not inside
  `extractText`.** Publishing from inside races the write that follows it — a
  fast transcript would be overwritten by the placeholder that asked for it.
- **Every paid attempt is PAYG-metered** (`PaygSurface.TRANSCRIPTION`,
  `TranscriptionMeterManager`, multimodal batch 4). Reserve → call → finalize on
  MEASURED units (`gpt-transcribe` and `gemini-transcribe-1` return no `duration`
  and are priced per second, so `probeAudioSeconds` (ffprobe, temp dir removed in
  `finally`) measures the seconds BEFORE the reserve and hold + settle use them,
  whenever any candidate is per-second priced; a failed probe is retried on the
  converted audio, and if the length stays unknown the byte worst case sizes the HOLD only, never a
  settle: `gpt-transcribe` (no length of its own) is skipped with a log line, Groq settles on its
  `duration`, `gemini-transcribe-1` on its last word end, and an answer that measured nothing releases
  the hold (chunk path: `costKnown: false`). Per-second = OPENAI, GROQ, LOCAL and
  the models in `TRANSCRIPTION_PAYG_PER_SECOND_MODELS`; any other Gemini row is
  per token on `usageMetadata`. Model choice is the constant map in
  `transcription.constants.ts`, not an env var) → or release on throw / timeout / empty transcript.
  Charged to the uploader. `requestId` = `transcription:${fileId}:${provider}`.
  A credit refusal is a RESULT that stops the candidate loop — never fall
  through to a second paid provider — and is recorded as `INSUFFICIENT_CREDIT`
  (402 or clamped hold) or `CREDIT_CHECK_UNAVAILABLE` (meter down; fails closed,
  no provider call). **One refusal does not stop the walk: a model with no price**
  (`PAYG_MODEL_UNPRICED`, `isUnpriced`). No hold exists and nothing was called, so
  the next vendor is tried (it does not use up a provider call); if no vendor answers,
  the walk ends `CREDIT_CHECK_UNAVAILABLE`. A vendor that fails after its hold
  releases that hold, so the user is charged once, by the vendor that answered. `PaygMeter` comes from the global
  `EntitlementsModule` in `AppModule`. Never log a balance (rule 37 item 4).
  A second call to the same provider in one job (another model, or the 429
  retry) is `…:${provider}:2` — its own hold, never a reuse.
- **Speech vendors and their order (2026-12-24, media-tools slice, part T1).** The dedicated
  transcribers, first to last: `gemini-transcribe-1` (Gemini Interactions API,
  `gemini-transcribe.adapter.ts`, word times), Groq `whisper-large-v3-turbo`
  (OpenAI-compatible adapter, word times), `gpt-transcribe` (OpenAI, no times). `whisper-1` and the gpt-4o
  transcribers are gone (OpenAI closes them 2027-02-26). The order is the admin setting
  `file.stt.providerOrder` (six allowed orders, default `gemini-groq-openai`, read
  through `CachedSettingsReader`, cached 60 s). A vendor counts as configured when the
  connector snapshot holds ANY row of it (the transcribers are not catalogue rows); the
  old Gemini chat rows follow the three, then LOCAL. Prices: routing-service seed v22
  (`gemini-transcribe-1` 54, `gpt-transcribe` 75, `whisper-large-v3-turbo` 12 micro-USD per second, no margin);
  a model with no price is never called for a user.
- **Word times: Highlights asks, never requires.** The HIGHLIGHT_STUDIO payer of
  `transcribe-chunk` returns `words: {startMs,endMs,text}[]` (ms from the chunk's start) when a vendor that gives them
  answered. `TranscriptionChunkManager#timedPricedFirst` puts the vendors that give word times AND have a rate
  card first; with none priced and configured it logs `no word-time vendor is priced and configured` and
  walks the vendors that worked before, so the chunk is still heard (never a 503 for want of times). Live Intelligence never asks.
  A video's derived audio (`needsSegments`) is ranked the same way (timed vendors first) and never drops OpenAI.
- **Which models, in what order, and when to move on** (rule 42 item 20).
  `selectTranscriptionCandidates` ranks: the dedicated transcribers in the admin's order, then ≤2 extra
  Gemini chat rows (stable `flash-lite` → `flash` first; preview /
  image / tts / live / non-transcription lines only if nothing stable exists).
  `TranscriptionManager#runCandidates` classifies each failure
  (`classifyTranscriptionFailure`): model refusal → next model; transient 429
  → one backoff retry per job, then skip the provider; no credit (402, or
  OpenAI `insufficient_quota`) or a refused key (401, 403) → skip the provider,
  no retry; a 200 with no text (`EMPTY_RESPONSE`:
  whitespace, or only `thought: true` parts) is an answer, not an error: no
  same-model retry, ONE second opinion by another model, and wordless again (or
  no other model) is "no speech" (2026-12-25); a measured silent track calls
  nobody, for audio files as for video; a
  `MAX_TOKENS` cut-off (`INCOMPLETE_RESPONSE`) → next model, no same-model
  retry; a 200 whose text is a text-only model refusing audio ("I'm sorry, but I cannot process
  audio files", `isModelAudioRefusal`, `TranscriptionResponseIssue.REFUSAL`, 2026-11-23: it reached Live
  captions) → next model, on BOTH the metered and the platform-paid path; a content-policy block (`SAFETY`, `RECITATION`, `PROHIBITED_CONTENT`,
  `BLOCKLIST`, `SPII`, `promptFeedback.blockReason`) → stop with
  `TRANSCRIPTION_CONTENT_BLOCKED_MESSAGE`; anything else → stop. Hard ceiling
  `TRANSCRIPTION_MAX_PROVIDER_CALLS` = 4. `extractionError` is always one of
  the fixed `TRANSCRIPTION_*_MESSAGE` sentences — never a raw axios string,
  because chat-service hands it to the model and the model repeats it.
- **Gemini is asked for a transcript, not an essay** (2026-09-25). One
  `generationConfig` (`buildGeminiGenerationConfig`): `temperature: 0` always,
  the granted `maxOutputTokens`, and `thinkingConfig: { thinkingBudget: 0 }`
  ONLY for `GEMINI_THINKING_OFF_MODEL_PREFIXES` (`gemini-2.5-flash-lite*`; 2.5
  Flash left on 2026-11-29 because 3.5-flash-lite, which serves it from
  2026-12-01, 400s on 0). 2.5 Pro 400s on 0, 2.0 has no thinking, 3.x uses
  `thinkingLevel` — anything unlisted gets no thinking field. The adapter
  joins only non-`thought` parts, logs `finishReason` + token counts (never
  the text), and throws `TranscriptionResponseError` (typed `issue`) for a
  block, a `MAX_TOKENS` cut-off or a reasoning-only answer; a plain empty
  answer returns '' and the manager's empty check throws the `EMPTY` issue.
- **A silent video track is `NO_SPEECH`, not `TRANSCRIPTION_FAILED`
  (2026-09-25).** After `extractAudio`, `VideoMediaManager.measurePeakVolume`
  runs ffmpeg `volumedetect` on the DERIVED MP3 through the same bounded
  `runMediaProcess` wrapper (`detectAudioVolume`, format whitelist `mp3` only,
  60 s budget, 64 KB stderr head). A peak below the setting `file.stt.silencePeakDb`
  (-50 dBFS) → `VideoAudioStatus.NO_SPEECH`, document line "No speech detected
  in the audio track.", **no transcription call and no hold**. A failed or
  unparseable measurement fails OPEN (logged, transcribed as before).
  Quiet-but-not-silent audio (at or above the level) is still transcribed; an
  empty answer there gets the one second opinion like any recording. Tests:
  `video-processing.manager.spec.ts` "silence gate",
  `volume-detect.utility.spec.ts`.

Runbook: [`skills/add-a-voice-note-or-transcription-path.md`](../../skills/add-a-voice-note-or-transcription-path.md) ·
[`docs/11-runbooks/runbook-voice-note-transcription-failed.md`](../../docs/11-runbooks/runbook-voice-note-transcription-failed.md).

## An answer with no words is not a transcript (2026-12-24)

Stamps, sound tags, or digits over faint audio are "no speech", never words (`isNoSpeechTranscript`, applied in
`TranscriptionManager` for metered calls and in the linked-recording path). Digits a voice really said are kept. Nothing
is charged. Detail: `docs/04-backend/service-guide-file.md`.

## Speech accuracy: hints, rules, order, second listening (2026-12-16)

Voice notes and video tracks no longer go out with one generic instruction. Full design: `docs/04-backend/service-guide-file.md` → "Speech accuracy".

- **Hints ride the upload.** `POST /files/upload` takes optional `sttLanguageHint` (BCP-47) and `sttContext`; they travel in the two job
  messages as optional fields (`sttHintFields`, `transcribeJobSchema`, `videoProcessJobSchema`). The context is untrusted: `cleanSttContext` strips
  links and markup, it is shown as DATA between `<background>` tags, bounded by `file.stt.contextMaxChars`, and NEVER logged. Chunked upload and
  `upload-internal` carry no hint yet.
- **One entry point for the accuracy features: `TranscriptionManager#runWithAccuracy`** (upload and video track). `transcribe-chunk`,
  `transcribe-media` and `transcribe-text` call `runCandidates` directly and are unchanged. `file.stt.hintsEnabled` = false is the kill switch.
- **The second listening is bounded and never blocks.** At most `file.stt.recheckMaxPerJob` extra calls, each one call with no retry under its
  own request id (`...-recheckN`); the correction is kept only if `acceptRecheck` allows it, else the first transcript stays. A new risk sign or
  acceptance rule needs a test in `stt-risk.utility.spec.ts` and a line in the guide.
- **Normalised audio is derived from scanned bytes** (`normalizeSpeechBytes`): the stored file was scanned at upload (rule 73), the conversion
  runs after, in the guarded ffmpeg wrapper (argument array, protocol and format whitelists, fixed names, no shell), inside the whole-file memory
  budget, never stored; failure sends the original. The hold keeps the ORIGINAL size.
- **The old transcription constants are settings** (`file.stt.providerTimeoutMs`, `maxProviderCalls`, `callsPerCandidate`, `rateLimitBackoffMs`,
  `refusedProviderCooldownMs`, `maxAudioBytes`): the constants in `transcription.constants.ts` are their seed defaults. `maxAudioBytes` is tighten-only.
  `TranscriptionManager` takes a `CachedSettingsReader` as its last constructor argument; specs pass `createDefaultSettingsReader()`.
- **Model keys** (`hardLanguageModel`, `easyLanguageModel`, `recheckModel`) are `ModelId` settings used only when the audio catalogue holds them
  (`findPreferredModels`). The admin screen must offer them through `ModelPicker` (rule 71): not built yet. Defaults: hard `gemini-3.1-flash-lite`,
  easy `gemini-2.5-flash-lite`, re-check `gemini-3-flash-preview`, each with an audio price row; `gemini-2.5-flash` is rerouted by Google since
  2026-12-01, so the model asked would not be the model priced. Migration `20261224210000_stt_models_follow_current_defaults` moves only a row that is
  still the untouched seed (value, default hash, no history row); an admin's own value stays. The shutdown guard reads these defaults
  (`tools/lib/vendor-shutdowns.constants.mjs`).

## Video is processed here: probe, plan limit, audio track, frames (multimodal batch 7)

A video upload lands `COMPLETED` with `extractedText = "[Video file: x.mp4]"`
(`VIDEO_PLACEHOLDER_PREFIX`), then `FileProcessingManager.requestVideoProcessing`
publishes `FILE_VIDEO_PROCESS_REQUESTED` (`publishConfirmed`) AFTER that write.
`VideoProcessingManager` (subscribed in `onModuleInit`) runs, in order:

1. **ffprobe** (`MediaToolAdapter.probeMediaFile`) → Zod-parsed
   (`ffprobe-output.dto.ts`) → `VideoProbeSummary`. Refused (row `FAILED`,
   readable `extractionError`, `VideoProcessingFailureReason`) on: no video
   stream, duration missing/≤0, width×height > 3840×2160, > 30 min, probe
   timeout, corrupt container, ffprobe missing.
2. **Thumbnail**: one JPEG ~10% in, ≤480 px wide, ≤96 KB, persisted in
   `extractionMetadata.media.thumbnailBase64`. Never fatal.
3. **Plan limit** (`VideoPlanLimitManager`, `Plan.maxVideoSeconds` via
   `resolvePlanLimit`): over it → `FAILED` `VIDEO_TOO_LONG_FOR_PLAN` naming the
   limit; `0` → `VIDEO_DISABLED_FOR_PLAN`; `null`/ADMIN → unlimited. No hold is
   taken. auth-service unreachable → the paid step is skipped
   (`VideoAudioStatus.ENTITLEMENTS_UNAVAILABLE`), the free steps still land.
4. **Audio track** → 16 kHz mono 32 kbps MP3 → `TranscriptionManager.transcribeDerivedAudio`
   (same candidate loop and PAYG meter as audio uploads; requestId
   `transcription:${fileId}:video-audio:${provider}`; held on the MEASURED
   seconds). OpenAI `verbose_json` segments; Gemini is told to emit `[mm:ss]`
   lines, parsed leniently. It never writes the row.
5. **ONE write** — `FilesRepository.saveVideoExtractionResult`: the timestamped
   document (header line + `[00:12–00:20] text` lines, or "No audio track." /
   "No speech detected in the audio track." / "Audio could not be
   transcribed: …"), status and `extractionMetadata.media`
   together.

Until that write `getIngestionState`, `GET /files` and `GET /files/:id` report
`PROCESSING` (placeholder) or `FAILED` (placeholder + `extractionError`). All
three use one mapping, `resolveEffectiveIngestionStatus` in
`utilities/effective-ingestion.utility.ts`. Never write a second copy (rule 42
item 12). The owner-facing pair stops saying `PROCESSING` after
`OWNER_PLACEHOLDER_PROCESSING_CEILING_MS`, so a lost job cannot keep the file
list polling forever. A placeholder older than
`VIDEO_PROCESSING_STALE_MS` is re-queued on poll (legacy rows, lost jobs) —
never in bulk.

The list's `?ingestionStatus=` filter matches the SAME effective status the
list shows (2026-09-25): `effectiveIngestionStatusWhere`
(`utilities/effective-ingestion-filter.utility.ts`) turns the mapping into a
query condition on the placeholder prefixes, `extractionError` and the owner
ceiling — PROCESSING includes fresh placeholder rows stored `COMPLETED`,
COMPLETED excludes them, FAILED includes placeholder rows with an error. No
migration, no bulk update (rule 42 item 10). `getFiles` uses ONE `now` for the
filter and the mapping. `effective-ingestion-filter.utility.spec.ts` proves the
two agree on every column combination with NULL-aware (SQL three-valued)
evaluation — `NOT (text LIKE …)` is NULL for a row with no text, so COMPLETED
lists `extractedText: null` explicitly.

**Idempotent by fileId**: a job whose row no longer carries the placeholder is
a no-op, and a Redis `SET NX` lock (`file:video-process-lock:<id>`, 15 min)
turns a concurrent duplicate into a no-op — a video is never transcribed twice.

**ffmpeg is spawned in exactly one file**, `common/utilities/media-process.utility.ts`:
`spawn(cmd, argsArray, { shell: false })`, stdin ignored, SIGKILL at a
wall-clock budget, stdout byte cap. Every input is preceded by
`-protocol_whitelist file,pipe` AND `-format_whitelist <video demuxers>` (blocks
the HLS/concat polyglot — verified on bookworm ffmpeg 5.1). The only input path
is `<mkdtemp dir>/input`; the user's filename never reaches an argument. The
temp dir is removed in `finally`. Every limit lives in
`constants/video-processing.constants.ts`; nothing is an env var.

**Frames** — `POST /internal/files/:id/video-frames` `{ userId, timestampsMs[1..8] }`
(service token; owner-checked, 404 otherwise; 409 until processed; 400 past
`durationMs`). JPEG ≤768 px, input-seeked. **Never persisted**: temp dir per
request + Redis cache (`file:video-frame:<id>:<ms>`, 10 min). Response capped
at 3 MB.

**Media facts on `/content` (batch 8)** — `GET /internal/files/:id/content`
adds `media: { durationMs, width, height, hasAudio, failureReason }` for a
video whose job wrote `extractionMetadata.media` (`readVideoMediaSummary`,
re-validated with `videoContentMediaSchema`; never the thumbnail or segments;
key absent for every other file). `?includeContent=false` returns `content:
null` — chat-service's research digest reads the transcript without pulling
the video bytes.

**Chunked-upload abort (2026-09-25)** — `DELETE /files/upload/chunked/:uploadId`
(JWT + `FILES_USE`). `ChunkedUploadManager.abort(userId, uploadId)` → 200
`{ uploadId, aborted }`; missing / expired / completed / someone else's session
→ `aborted: false`, never an error, and a stranger's session is not touched
(no enumeration). Frees the session's temp chunk dir via the existing
`cleanup()`; a late chunk gets the ordinary 404. Tests:
`chunked-upload.manager.spec.ts` (abort block), `files.controller.spec.ts`.

**Cancellation (pack section 72, 2026-09-25)** — `POST /files/:id/processing/cancel`
(JWT + `FILES_USE`, owner-only; a stranger's id or a missing id is the SAME
404). Answers 200 `{ fileId, ingestionStatus, cancelled }`, where
`ingestionStatus` is the owner-facing effective status after the call.
Idempotent: not a video, or not processing (ready / failed / already
cancelled) → 200 `cancelled: false` with the current status.

- **Decided state:** a cancelled video ends `FAILED` with
  `VideoProcessingFailureReason.PROCESSING_CANCELLED`, `extractionError`
  "Processing was cancelled." (`describeVideoFailure`), `extractedText: null`,
  and `file.video_process_failed` published once. The upload stays stored and
  downloadable — FAILED is for the processing. NOT COMPLETED-with-a-note: a
  COMPLETED row tells chat-service the document is ready and routes the note to
  a model as content. The cancelled `extractionMetadata.media` carries NO probe
  facts (thumbnail at most): with no measured `durationMs`, chat-service's
  native-video gate can never send a cancelled video's bytes to a model.
- **Mechanics (replica-safe):** `VideoCancellationManager.cancel` sets
  `claw:file:video:cancel:<fileId>` in Redis (TTL = the lock TTL) AND writes the
  cancelled result immediately when the row is still the placeholder. The job
  (on any replica) reads the flag at every step boundary (probe → thumbnail →
  plan → audio extract → volume detect → transcription → save) and through a
  bounded poll (`VIDEO_CANCEL_POLL_INTERVAL_MS` = 1 s, at most
  `VIDEO_CANCEL_MAX_POLLS`, cleared in `finally`). The poll aborts the job's
  `AbortSignal`: `runMediaProcess` SIGKILLs the running ffmpeg/ffprobe child
  (`MediaProcessStatus.ABORTED`; an already-aborted signal never spawns), and
  the provider HTTP call is aborted through axios `signal`.
- **Money:** an aborted (or cancel-raced) transcription RELEASES its hold with
  reason `CANCELLED` (`TranscriptionMeterManager.releaseCancelled`), never
  finalizes; a cancel before the hold takes none. `TranscriptionAttemptStatus.CANCELLED`
  ends the candidate walk — it never falls through to the next provider.
- **No overwrite:** `FilesRepository.saveVideoExtractionResult` is conditional
  (`updateMany` where COMPLETED + `[Video file: …]` + no reason) and returns
  whether it wrote. Route and job race through it; the loser writes nothing and
  publishes nothing, so a late job never overwrites a cancelled row and never
  publishes `file.video_process_completed` after a cancel. The stale re-queue
  never touches a cancelled row (it has `extractionError`).
- **Log:** `videoCancel fileId=… step=… outcome=CANCELLED|NOOP holdReleased=… childKilled=…`
  (`step=REQUESTED` from the route). No transcript text, no balance.
- **Not faked:** a provider call already answered is not "un-billed" at the
  provider; we only release OUR hold. Nothing is cancelled at the provider.
- Tests: `video-cancellation.manager.spec.ts`, `video-cancellation.service.spec.ts`,
  `video-processing.manager.spec.ts` "cancellation", `transcription-metering.spec.ts`
  "cancelled video", `media-process.utility.spec.ts` (abort), `files.controller.spec.ts`.

ffmpeg is installed in BOTH images (`Dockerfile.dev`, `Dockerfile` runner) with
a build-time `ffmpeg -version` check. Runbook:
[`skills/debug-a-video-the-model-cannot-read.md`](../../skills/debug-a-video-the-model-cannot-read.md).

## Video jobs lost to a restart are re-queued (2026-09-29)

`VideoStaleRecoveryManager` re-queues a video job whose lock outlived a restart: it sweeps at boot
(5 s grace) and every 60 s, deletes only a lock owned by a dead process (compare-and-delete),
and fails the file after `VIDEO_STALE_MAX_REQUEUES` attempts. The boot grace is safe ONLY
because file-service runs as one replica — if it is ever scaled, the grace must become the full
window and "foreign owner" no longer means "dead".

Full mechanism: [`service-guide-file.md`](../../docs/04-backend/service-guide-file.md#stale-video-recovery-2026-09-29).

## Generated audio is stored, never transcribed (multimodal batch 9, 2026-09-25)

`POST /internal/files/store-generated-audio` (service token, Zod
`storeGeneratedAudioSchema`: `userId`, `filename`, `mimeType` ∈ {`audio/mpeg`, `audio/mp4`,
`audio/wav`}, base64 ≤ the 50 MB file cap, optional `transcript` ≤ 20,000 and `provenance`) stores
the audio chat-service synthesised for a reply's owner ("Read aloud").

- Same security pipeline as an upload (magic bytes, ClamAV, sanitized name).
- Stored **COMPLETED** with the spoken text as `extractedText`, and **no**
  extraction job, transcription event or upload event: transcribing our own
  speech would charge the user (PaygSurface.TRANSCRIPTION) for text they already
  have. Do not route generated audio through `upload-internal`, which does.
- Ordinary file ownership: the owner downloads it through `/files/download/:id`;
  retention applies; chat-service re-synthesises (new generation) when it is gone.

## Media metrics (pack §67, 2026-09-26)

`FileMediaMetricsService` (global `MetricsModule`, `GET /api/v1/metrics`, public,
internal only — nginx has no route; the logging interceptor skips its successes):

- `claw_file_transcription_attempts_total{provider,outcome}` — per provider call in
  `TranscriptionManager.tryCandidate` (success / empty / refused / rate_limited /
  failed / cancelled; `TERMINAL`, `MODEL_REJECTED`, `QUOTA_EXHAUSTED`,
  `INCOMPLETE_RESPONSE` all count as failed).
- `claw_file_transcription_job_duration_seconds{source,status}` — upload vs video audio.
- `claw_file_video_processing_total{outcome}` + `_duration_seconds` — recorded in
  `process()` before the single write (`video-processing-outcome.utility.ts`).
- `claw_file_media_queue_wait_seconds{job}` — consumer start minus the request event's
  `timestamp` (now read by both job DTOs, optional).

Labels are enums or `TRANSCRIPTION_PROVIDER_PRIORITY`; anything else is `other`.

## Generated video (ADR-137)

`POST /internal/files/store-generated-video` stores a clip image-service produced
(`FilesService.storeGeneratedVideo`, cap in `generated-video.constants.ts`). Same ownership
and service-auth rules as the generated-image route; the file is the user's, source
`GENERATED`.

- **Clip stream (2026-12-24):** `POST /internal/files/store-generated-video-stream` is how image-service sends a finished clip: raw octet-stream,
  scanned from a private temp file before `storeArchiveOutput`; the row keeps `content` null and `writeFileContent` serves `video/*` rows from disk.
  Listed in `isScanStreamRequest` (no JSON parser, no whole-body budget). The base64 route stays for other callers.
- **Compose (2026-12-24):** `ComposeModule`, `POST /internal/files/compose`, `/compose/capabilities`, `/compose/stop`: spec as the JSON input, assets named by
  asset id, MP4 out, no ops, everything scanned; off until `file.compose.enabled`. See the service guide.
- **`POST /files/extract-text` reads office documents too (2026-11-01):** `.docx`, `.xlsx`, `.pptx` and `.rtf` come back as ONE page (`totalPages: 1`, a `pages` range is ignored) via `extractTextFromDocument`; XLSX/PPTX go through a private temp folder (0600) that is removed in `finally`. Stateless like the PDF path: no row, no event, no bytes kept. DOCX is read by `extractTextFromDocxBounded` (`word/document.xml` only, the same bounded reader as XLSX/PPTX), NOT by mammoth, which has no caps (upload uses the same reader since 2026-11-01, mammoth is removed from this service; upload text is one newline per paragraph and ignores headers, footers, notes and comments); every OOXML reader refuses a repeated entry name, text is found by the forward-only `elementsOf` scan (NEVER a lazy `[\s\S]*?` regex over a part: quadratic on unclosed openers, 80,000 took 3.3 s), and returned text is capped at `DOCUMENT_TEXT_MAX_CHARS` with a visible cut line. Keep the temp-folder cleanup and the parsers' bounds; do not add a format without a parser that has them. Live-checked on the dev stack with real files.
- **Scanned PDF vs short text PDF (2026-10-01):** `extractTextFromPdf` now sets `isScanned` only when every page has no text AND `getImage()` finds an image (default 80px threshold). A PDF with under `SCANNED_PDF_CHAR_THRESHOLD` characters of real text keeps its text; it used to go to OCR and come back as `[Image file: ...]`. The parser's `-- N of M --` page markers are ignored (page text is checked, not `result.text`). Not live-verified until deployed.

## Platform-paid linked recording: `POST /internal/files/transcribe-media` (ADR-251, 2026-12-01)

- Caller: research-service only (service token, own controller `files-media-internal.controller.ts`). One recording
  a user linked in research. `platformPaid`: never add a wallet hold or a `userId` to this route.
- Body: `{requestId, fileName, mimeType, contentBase64, maxSeconds <= 900, maxCostMicroUsd <= 500000}`. Max 20 MB.
- Length is measured BEFORE any provider call (unmeasurable audio is refused). No model whose worst case times
  `TRANSCRIPTION_CALLS_PER_CANDIDATE` passes `maxCostMicroUsd` is asked; an unpriced model never is. LOCAL is free.
- Always 200 with `outcome` TRANSCRIBED | NO_SPEECH | REFUSED | FAILED, `segments[{startSec,text}]`, `costMicroUsd`.
- The caller books the cost. This service books it (`transcription_platform_costs`, surface `RESEARCH_MEDIA`) only
  when the reply is never written (`onUndelivered`). A walk longer than a chunk sets `maxAudioSeconds`.
- Files: `managers/transcription-media.manager.ts`, `utilities/transcribe-media.utility.ts`,
  `constants/transcribe-media.constants.ts`, `dto/transcribe-media.dto.ts`, metric source `RESEARCH_MEDIA`.

## Platform-paid chunk transcription: `POST /internal/files/transcribe-chunk` (ADR-221, 2026-11-22)

- Live Intelligence STT. Service token only (`@Public()` + `ServiceTokenGuard`). Body `{ contentBase64, mimeType: audio/*, languageHint?, context?, models?, payer?, requestId }` (the last three optional, see "Speech hints" below). Limits: 2 MiB decoded (413 `TRANSCRIBE_CHUNK_TOO_LARGE`) and 30 s measured by ffprobe (422 `TRANSCRIBE_CHUNK_TOO_LONG`). An unmeasurable chunk fails open to the byte bound.
- Reuses `TranscriptionManager#runCandidates` with `platformPaid: true`. In that mode `attemptPlatformPaid` takes **no PAYG hold**, its output ceiling is the estimate a hold would have used, and an empty answer COMPLETES with `''` (200 `noSpeech: true`). There is no same-model retry and no fall-through for silence.
- 200 `{ text, language|null, provider, model|null, durationSeconds, costMicroUsd, costKnown, noSpeech, failedAttempts[] }`. 502 `TRANSCRIBE_CHUNK_FAILED` when the walk fails (temporary); **422 `TRANSCRIBE_CHUNK_BLOCKED`** when the provider's content policy refused the audio (**permanent, never retry**); 503 `TRANSCRIBE_CHUNK_UNAVAILABLE` when there is no candidate; 503 `TRANSCRIBE_CHUNK_PROVIDER_REFUSED` when every provider refused its key or has no credit (401, 402, 403, `insufficient_quota`), which live-service does not retry. Such a provider is not called again for 60 s (`TRANSCRIPTION_REFUSED_PROVIDER_COOLDOWN_MS`, in memory, per instance); the error stays the same.
- `failedAttempts` (2026-12-01) lists every earlier call of the request that was billed (or may have been) and gave nothing: `{ provider, model, reason, durationSeconds, inputTokens, outputTokens, costMicroUsd, costKnown, estimated }`. It is on the 200 and on the 502/422 error body. `costMicroUsd` of the 200 is still the successful call only, so the caller adds the two and never counts one twice. A block is permanent only when no rate-limited or out-of-quota provider was skipped before it (that one may read the audio next time).
- `costMicroUsd` is an ESTIMATE (`utilities/transcribe-chunk-cost.utility.ts`) that prices units the way the meter settles them: OpenAI per measured second, Gemini on reported tokens. LOCAL = 0. Rates come from `TranscriptionRateClient` → routing-service `GET /api/v1/internal/router-models/costs/:provider/:model` (Service auth, 5-min cache, fails soft to `costKnown: false`). This needs `ROUTING_SERVICE_URL`, which is already in the root `.env` and defaults to `https://routing-service:4004`.
- live-service charges viewers itself on `PaygSurface.LIVE_INTELLIGENCE` and records this cost once in `LiveProviderCost`. file-service never charges a user for a chunk.
- Deploy order for `failedAttempts` and the 422: **live-service first, then file-service** (one release is fine). An older live-service ignores the new field, but reads any 422 as "this chunk is refused" and fails a Highlight chunk at once. `estimated` and `x-caller-timeout-ms` need no order.
- Files: `managers/transcription-chunk.manager.ts`, `services/transcription-chunk.service.ts`, `clients/transcription-rate.client.ts`, `dto/transcribe-chunk.dto.ts`, `dto/model-rate-response.dto.ts`, `constants/transcribe-chunk.constants.ts` (design record), `types/transcribe-chunk.types.ts`, error codes `TranscribeChunkErrorCode`, metric source `LIVE_CHUNK`.
- **Two payers (2026-11-29).** Optional body `payer` is the closed enum `TranscribeChunkPayer`: `live-intelligence` (default) or `highlight-studio`. `TRANSCRIBE_CHUNK_PAYERS` maps it to the walk's platform `userId`, `fileId` label and metric source (`LIVE_CHUNK` / `HIGHLIGHT_CHUNK`); it is never a user id and neither takes a hold. live-service sends `highlight-studio` for Highlight TRANSCRIBE and books the cost in `HighlightProviderCost`. Deploy file-service before that live-service: an older one answers 400 to the field.
- Honest gaps: there is no per-endpoint rate limit or ffmpeg concurrency cap; live-service owns admission and the daily provider budget. The hints below are best effort: they steer the model, they do not guarantee the language.
- **Speech hints (2026-12-13, ADR-247 amendment, ADR-303).** A real job (98 minutes of Egyptian Arabic) came back with Azerbaijani lines and garbled game words: no caller sent `languageHint`, the service never used it and the instruction held no context. Now: `languageHint` goes to Gemini as a tagged line of the instruction (as validated by the DTO) and to OpenAI as `language` only when its primary subtag is a two-letter ISO-639-1 code (`pt-BR` becomes `pt`; anything else is not sent). `context` (optional, at most 2,400 characters on the wire, cleaned to 600: control, format and angle-bracket characters removed, whitespace folded) goes to Gemini inside a delimited DATA block that the instruction says is background, never an order, and to OpenAI as `prompt`. `models` (optional, at most 3 `{ provider: GEMINI|OPENAI, model }`) are tried FIRST, and only when they are audio-capable catalogue entries (`findPreferredModels`; a catalogue that cannot answer, or a model that is not audio, means the normal walk), then the walk continues as before; the walk's `TRANSCRIPTION_MAX_PROVIDER_CALLS` (4) is unchanged. With none of the three the request, the instruction and the provider calls are byte for byte what they were (`buildChunkInstruction`). The context is user-influenced text (a title, a brief term): it is never logged. Files: `utilities/transcribe-chunk-hints.utility.ts`, `clients/transcription-capability.client.ts`, `utilities/transcription-candidates.utility.ts`. **Known limit:** OpenAI's `prompt` can be echoed back on silent audio (the usual speech-model prompt hallucination); not mitigated, watch for the title appearing in a transcript of silence. **Deploy order: file-service BEFORE live-service**: the request DTO is strict, so an older file-service answers 400 to `context` or `models`, and live-service retries or fails the chunk.
- **Spoken language (2026-11-24).** The chunk walk passes `TRANSCRIBE_CHUNK_INSTRUCTION`: verbatim in the spoken language and script, sung lyrics count and every sung line starts with ♪ (2026-11-26; a chunk of only note signs is `noSpeech`), a leading `[[lang:xx]]` tag. `splitChunkLanguageTag` removes every tag and returns the first as `language` (OpenAI's own `language` wins when present); a tag with no words is `noSpeech`. Before this every Live caption had `language: null`.

## What the platform pays for (2026-12-01)

A provider bills every 200, also one nobody can use: cut off at `MAX_TOKENS`, blocked, reasoning only,
empty, a text-only model's refusal, or an answer that raced a cancel. An HTTP error is not billed.

- **The adapter must send the usage out with the failure.** `TranscriptionResponseError.billed` carries
  what the provider answered; throwing a new response issue without it makes the call free in our books
  while Google charges for it.
- `TranscriptionManager#noteUnusable` records each one as it happens, once. **No user is ever charged:**
  their hold is released as before.
- **Chunk route:** the calls go to the caller in `failedAttempts`; file-service stores nothing for them, unless the
  reply is never written (next section).
- **User-metered paths** (upload, video audio, `transcribe-text`): `TranscriptionCostManager`
  writes `transcription_platform_costs` (surface, provider, model, reason, seconds, tokens,
  `cost_micro_usd`, null when the rate card is unreadable). A write that fails is logged
  (`recordPlatformCost: not written …`) and changes nothing for the user.
- Admins read the table at `/admin/speech-costs`: `GET /files/admin/transcription-costs?days=1..90`
  (`TranscriptionCostsAdminController`, admin role AND `ADMIN_USAGE_VIEW`). Sums by UTC day, provider, model and
  `surface`, split into cut off, blocked, reply never received and other failed, with estimates counted across them.

## A call that never answers, and a caller that leaves (2026-12-01)

- **The one place a request leaves for a provider is `sendToProvider`.** A sent call with no outcome (timeout, abort,
  connection lost: `unansweredReasonOf`) becomes a bound (`unansweredUsageBound`: audio plus instruction in, the
  granted output ceiling out) with `estimated: true`. An error status, a failed connect or a refused request is not
  billed and records nothing. Never estimate around a connector lookup or a credit check: they are not provider calls.
- **A chunk caller states its patience** in `x-caller-timeout-ms` (5,000 to 150,000; otherwise the payer's own 20 s
  or 60 s). Every provider call ends 3 s before it (`deadlineAt`); none starts with under 3 s left, and none starts
  once the caller has left. A walk with a `deadlineAt` passes the time left to the adapter as its timeout.
- **Exactly one side books.** `watchTranscribeCaller(response, header).onUndelivered` fires only when the reply is
  never written (before it was ready, or while it was sent): then every call of the request goes into the ledger,
  a good one as `UNDELIVERED`. A new platform-paid route must do the same; never decide on `hasLeft()` after the
  work, which misses a caller that leaves during the write.
- **Not covered:** a process that dies during a provider call writes nothing.

## Billed media read: `POST /files/transcribe-text` (ADR-216, 2026-11-02)

- Stateless, authenticated (`FILES_USE`), body `{ contentBase64, fileName, mimeType? }`, 200 `{ text, durationSeconds, provider, model?, truncated }`. Nothing is stored, no event is published.
- Audio: mp3, m4a, wav, ogg, flac, aac (`.webm` only with an `audio/*` mimeType), 12 MB cap (413). Video: mp4, mov, mkv, webm; the transcript of the AUDIO TRACK only. Video duration cap `min(plan maxVideoSeconds, 1800 s)`; plan value 0 means disabled.
- Errors `TRANSCRIBE_READ_*`: 400 `EMPTY_MEDIA`; 402 `INSUFFICIENT_CREDIT`, or `PROVIDER_COST_BUDGET_EXCEEDED` when the plan's monthly limit is reached (own code, no prefix, never "add credit"); 422 `UNSUPPORTED_MEDIA_TYPE`, `MEDIA_TOO_LONG`, `VIDEO_DISABLED_FOR_PLAN`, `MEDIA_UNREADABLE`, `NO_AUDIO_TRACK`, `AUDIO_EXTRACTION_FAILED`, `NO_SPEECH`; 422 `BLOCKED` (content policy, permanent, since 2026-12-01); 502 `FAILED`; 429 `BUSY`; 503 `CREDIT_CHECK_UNAVAILABLE`, `ENTITLEMENTS_UNAVAILABLE`, `TOOL_UNAVAILABLE`, `UNAVAILABLE`. Every 400/401/413/422 answers before any hold.
- Money: the existing transcription meter, booked to `PaygSurface.TRANSCRIPTION_READ`, requestId `transcription-read:{userId}:{uuid}:{provider}`. The ranked provider walk is the one above (Gemini, OpenAI, free LOCAL last). A read does NOT count against the day/week/month token windows (rule 46: those are chat tokens enforced by chat-service) and is never free-allowance eligible (rule 37 item 22).
- Files: `managers/transcription-read.manager.ts`, `services/transcription-read.service.ts`, `dto/transcribe-text.dto.ts`, `constants/transcribe-read.constants.ts` (design record), `utilities/transcribe-read-media.utility.ts`.
- Per replica at most `TRANSCRIBE_READ_MAX_CONCURRENT` (2) reads run at once; the next one is a 429 `TRANSCRIBE_READ_BUSY` before any ffmpeg or hold, so a client may retry it without a double charge. Only a read that passed the cheap checks takes a slot, and a slot is given back on any outcome (2026-11-23).
- Live check: `scripts/qa/live-transcribe-smoke.mjs` (no token, empty, unsupported, unreadable after a real ffprobe, a 12-request burst: 2 ran, 10 busy, no 5xx). Nothing in it reaches a provider.
- Honest gaps: a real speech file through a real provider is proved only by the 2026-11-02 run (6 s, 29 micro-USD); audio duration is not capped beyond 12 MB (hold bounded at 7,200 s).

- A video renamed as audio (`.mp3`) is probed and read through the video path, so it meets the plan's `maxVideoSeconds` gate (0 = disabled); cover art (mjpeg, png and other still codecs) keeps a file on the audio path. A probe that cannot read the bytes fails open to the audio path (ADR-216 amendment 2026-11-02).

## Internal routes need the service token (security audit 2026-11-27, rules/68)

Every controller under `internal/...` here has a class-level `@UseGuards(ServiceTokenGuard)` (`@Public()` only lifts the
user JWT), and every call this service makes to another service's internal route sends
`Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`. The repo test `tools/__tests__/internal-controllers-guarded.test.mjs`
fails on an unguarded internal controller. An anonymous call to a sibling's internal route now gets 401.

## Child tools see no secrets (security, 2026-11-29)

`runMediaProcess` gives ffmpeg/ffprobe only `childEnvironment()` (`common/constants/child-process.constants.ts`):
they parse user uploads, so no database URL, token or key may reach them.

## Audio tokens in transcription billing (2026-11-29)

A Gemini transcription holds `seconds * 32` as `audioPromptTokens` and settles on Google's
`promptTokensDetails` AUDIO count (`extractGeminiUsage`; without usage, the reserved prompt minus the
128-token instruction). Platform-paid chunk estimates use the same rate card.

**The adapter must copy every usage field it settles on (fixed 2026-11-30).** `transcribeWithGemini`
builds its own usage object, and both settlements read that object, not Google's answer. It kept four
fields and dropped `audioPromptTokens`, so every reported-usage settlement priced the clip at the TEXT
input rate (gemini-2.5-flash-lite: audio $0.30 per million, charged as $0.10); only the no-usage fallback
used the audio rate. It now forwards `audioPromptTokens` and `cachedAudioPromptTokens`. A new field in
the shared usage type is added in the adapter too, and
`adapters/__tests__/gemini-transcription-audio-billing.spec.ts` runs Google's metadata through to the
finalize input and the chunk cost. Not confirmed against a live Gemini bill.

## Browser responses are metadata only (2026-11-29, rules/07 item 9)

- Never return a `File` row to a user route: `toOwnerFileView` drops `content` (base64 of the whole file)
  and `extractedText`. The list repository and `findById(id, { metadataOnly: true })` do not even
  read either column (list, single file, delete, download, chunk ownership check, no chunks).
- Downloads stream from disk (`openStoredFile` + `sendStoredFile`). Never `readFile` a stored file
  to send it: that holds the whole file in memory and blocks every other request while it reads.
- `GET /files/:id` has no chunks. `GET /files/:id/chunks` is the viewer's preview, cut at
  `CHUNK_PREVIEW_MAX_CHARS` (200,000) with `truncated` on the cut piece. chat-service reads the
  internal routes, which are unchanged.
- Production before this: the list answered 41-113 MB and the app gave up after 30 s.

## Whole files wait for memory, and names are trimmed by loops (2026-11-29)

- **A byte budget for whole files.** Finishing an upload and extracting its text each hold the whole file
  several times over: the bytes, the base64 copy for `content`, the decoded text, and the copies the
  database driver makes while it writes either. Six 45 MB uploads finishing together peaked the service
  near 1.5 GB. All of that work now runs inside `wholeFileMemoryBudget`
  (`common/utilities/whole-file-memory-budget.utility.ts`, a `ByteBudget`, 64 MiB: one file of any size up to
  the 50 MB cap or two of up to 32 MB; files under 1 MiB never wait): `completeChunkedUpload` (it asks `ChunkedUploadManager.declaredSizeBytes` first, so nothing is read
  while it waits), `persistUploadedFile`, `createInternalFile` and `FileProcessingManager.extractAndStore`.
  Waiting is first come, first served; a file bigger than the budget runs alone; a file that has waited
  90 s starts anyway (`WHOLE_FILE_MEMORY_MAX_WAIT_MS`), so one stuck place cannot stop every later upload.
  A new path that holds a whole file in memory must go through it. Nothing stored or returned changes,
  only when each file runs. Measured with `scripts/qa/stress-files.mjs`: six 45 MB uploads at once peaked
  at 1534 MiB before and 629 MiB after, and the Files list answered in p95 125 ms during them (was 723 ms).
- **One copy while reassembling.** `reassemble` is async: it adds up the chunk sizes on disk first (a size
  mismatch is refused before a byte is read), then reads each chunk into ONE buffer of the exact size.
  It no longer reads every chunk and joins them with `Buffer.concat`, which held the file twice.
- **Async disk for uploads.** `writeStoredFile` and `readStoredFile` are the promise twins of `saveFile` and
  `readFile` (same root check, same name rules). Share copies (12 MB cap) and archive children still use the
  synchronous pair; generated audio, video and images moved to the async one on 2026-11-30.
- **Writes never read the row back.** `create` omits `content`; the status, extraction, child and archive
  metadata writes select the id only; `delete` omits `content` and `extractedText`. No caller read those
  columns back, and each read pulled the whole base64 or text through the driver.
- **Names from an upload are never trimmed with a regex.** `trimTrailingSlashes` replaces `/\/+$/` (archive
  entry names, base URLs, the public site URL), `trailingPartNumber` replaces `/(\d+)\.xml$/`, and
  `findShadowingLink` (a rolling hash over the path, every hit confirmed by comparing the text) replaces
  building every ancestor of an entry path as a string. A 200,000-slash entry name took 17 s, and a
  65,535-character `a/a/a/...` name took 5.3 s and 1 GB of heap. Specs in `common/utilities/__tests__`
  compare each with the old code on generated inputs and time 200,000 hostile characters.
- **A message or log line that names an archive entry uses `displayEntryName`** (200 characters plus the
  length), never the raw name: policy refusals, the listing parser, `resolveSafeOutputPath`,
  `collectedSkipStatus` and the OOXML size errors all do. `extractionError` is handed to the model by chat,
  so a 200,000-character name must not reach it. `seven-zip-extraction.utility.ts` joined
  `archive-policy.utility.ts` in the `security/detect-non-literal-fs-filename` waiver (`oxlint.config.mts`): its
  paths are the stored temp archive or `resolveSafeOutputPath`-confined staging paths.

## What a stored file may do after the scan: SVG, names, Office packages (2026-12-03, ADR-262 addendum)

- **An SVG is never inline.** `streamStoredFile` sends only `INLINE_IMAGE_MIME_TYPES` (png, jpeg, gif, webp, avif, bmp) inline;
  every other type, an SVG above all, is an `attachment`, and every download carries `X-Content-Type-Options: nosniff`.
  `image/svg+xml` stays an accepted upload type (chat reads it as text, the attachment preview lists it) and is not parsed or
  sanitised here: it is never rendered by us. `publish-copy` copies only `PUBLISHABLE_COPY_MIME_TYPES` (png, jpeg, gif, webp);
  anything else answers an empty 200 and the share drops the asset. It requires `ownerUserId` and copies only that
  user's file (2026-12-31): never copy by file id alone.
- **Every stored name is `uniqueStoredName(safeName)`** (clock, `randomUUID()`, the last 120 characters of the name), including
  `share-` copies. Never write `${Date.now()}-${name}` again: two uploads in one millisecond overwrote each other. Old rows keep
  their paths.
- **Office packages (`.docx` `.xlsx` `.pptx`) get an `ooxml_package` check** in `FileSecurityManager.runAllChecks`
  (`common/utilities/ooxml-package-check.utility.ts`, relationship parts in `ooxml-relationships.utility.ts`). Refused, with
  `reasonCodes` `ooxml_package` plus one of `ooxml_macro_project`, `ooxml_external_relationship`,
  `ooxml_relationship_part_unreadable`, `ooxml_relationship_part_too_large`, `ooxml_too_many_parts`, `ooxml_package_unreadable`:
  a macro project; an external relationship that is not the whole hyperlink type URI; ZIP64, a truncated, doubled or lying end
  record, a central/local name mismatch, a duplicate (case-insensitive) or unsafe part name. **Fail closed**: a package this
  reader cannot establish is refused, never waved through. The macro-enabled MIME types are not accepted at all. The check reads
  the central directory of the buffer, inflates only `.rels` parts under 1 MiB each (16 MiB in all) and extracts nothing. A test
  fixture declared as an Office type must be a real package (the scanned-routes spec builds one with JSZip).
- **No XML parser dependency here.** The relationship tokenizer is strict and fail closed (no DOCTYPE, comment, CDATA, PI, `&`,
  duplicate attribute, non-UTF encoding). If a parser dependency is added (lockfile change, rule 13 wrapper) swap it in under the
  same tests.
- **A scanner reply that is neither OK nor FOUND** (`ClamScanOutcome.UNEXPECTED`) answers 422 with `reasonCodes`
  `["antivirus_unexpected_response"]`, NOT `antivirus_scan` (which means infected). The English message is unchanged; the reply
  text never reaches the code. Clients: `antivirus_unavailable` = try again, `antivirus_unexpected_response` = scanner trouble
  (not the user's file), `antivirus_scan` = infected.
- **A PDF is opened with `PDF_OPEN_SAFE_OPTIONS`** (`common/constants/pdf-parser.constants.ts`: `isEvalSupported: false`,
  `enableXfa: false`, `useWorkerFetch: false`; no CMap, font or WASM URL). Never `new PDFParse({ data })` alone, and spread
  the constant into a new object per open: pdf-parse writes into what it is given.
- **Not covered:** Office field codes (DDE, INCLUDEPICTURE), embedded OLE or ActiveX binaries, and a ZIP read differently by
  Office than by every reader here.

## Deleted accounts are remembered by hash (ADR-266)

- `deleted_accounts` is keyed by SHA-256 of the user id, a lookup key, not a password hash. CodeQL reads any value
  coming from a function named `*Password*` as a password, so the unlock read is `findForUnlockRetry`.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Admin-tunable settings live here (rule 76, ADR-295, ADR-300, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-file.md#admin-tunable-settings-rule-76-adr-295-adr-300). file-service is the first service on the
shared `@claw/shared-settings-nest` package: `modules/tunable-settings/` owns the `file.*` keys and the one wrapper module
(`FileTunableSettingsModule`); everything else is in the package.

- **`file.chunkedUploadMaxOpenSessionsPerUser` is tighten-only**: 2 to 10, default 10 = the ceiling `CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING`
  (`invariant(security)`, rule 73: cap x 50 MB x 24 h bounds the unscanned staged bytes). Never raise the maximum above the default, never make it
  fail closed. `ChunkedUploadManager.init` reads it per call from the injected `CachedSettingsReader`; a spec that builds the manager passes
  `createDefaultSettingsReader()` or `createLoadedSettingsReader()` (`modules/tunable-settings/__tests__/support`).
- **`ARTIFACT_PUBLISH_THROTTLE` stays a constant**: a `@Throttle` argument is read once at class load, so it cannot be Live.
- **Routes are `/api/v1/files/admin/tunable-settings`** (inside the already-proxied `/api/v1/files`), `@Roles(ADMIN)`; reads need
  `ADMIN_SYSTEM_VIEW`, writes `ADMIN_SETTINGS_MANAGE` + a reason + `expectedVersion`. Out of bounds is 400, never clamped; stale is 409.
- **The boot seeder is `INSERT ... ON CONFLICT DO NOTHING`**; migration `20261212150000_tunable_settings` is additive and idempotent, the actor
  columns have no foreign key, and `AccountPurgeManager` nulls them first when an admin account is erased (`anonymiseSettingsActor`).
- **Metrics**: `claw_file_settings_*` joins `GET /api/v1/metrics` through `FileMediaMetricsService.registerSection` (scrape job
  `claw-file-media`). Never put a setting value in a label or log.

## The daily slot of a file made here (2026-12-22)

`FileSlotManager` is the only place of this service that takes a `FILE_TRANSFORM` slot: for a conversion or edit
(`file-transform`), a link or owned file in another image, text or ZIP form (`LinkFileService`) and an extracted or
packed archive (`ArchiveOperationService`, reserved after the password checks). Bytes as they are, text handed to the
renderer and opening an archive take none.

- `reservation` in the request names the slot (`fileReservationKey`): a repeat gets the kept answer, never a second file or
  count. `null`: an input of a step counted later. Absent (an older chat-service): counted under a one-time key.
- `planLimit` on an answer means the plan refused; the link code is then `BUSY` and the archive code `FAILED`.
- Never reserve in a controller, a caller or a second place: chat-service takes no slot for these files.

## Delivering a linked or owned file (ADR-315, 2026-12-22)

`POST internal/files/deliver` (`FilesLinkInternalController`, `ServiceTokenGuard`) answers a `LinkFileResultCode`.
`LinkFileService` loads the link (`downloadLink`, pinned egress) or the user's own file, takes the type from the bytes,
calls `FilesService.scanBeforeUse`, and only then keeps, converts, extracts or zips. Never parse before the scan.
`RENDER_NEEDED` hands text to chat for file-generation-service. Limits: `file.link.maxDownloadMb`,
`file.link.downloadTimeoutMs`, `file.link.smallerScalePercent` (`resize`, images only), and for every converted
picture `file.link.maxImageSidePx`, `file.link.maxImageMegapixels`, `file.link.imageTimeoutSeconds`.

- `FILES_USE` is checked first, as for an upload. Audio, video and archives handed back are stored unprocessed
  (`createInternalFile(body, { handBack: true })`): processing would charge transcription credit.
- **Never parse an untrusted web page on the event loop**: `readablePage` runs in a worker under
  `file.link.pageReadTimeoutMs`.
- The renderer reads `render.markdown` as Markdown: build it with `link-markdown.utility.ts` (tables, hard breaks,
  escapes), never pass raw text.

- **Bound what you build while building it** (`bounded-rows.utility.ts`, `*ToBoundedMarkdown`, `eachElement`):
  never pad to a source's own column or row count, and check passed-through Markdown with `fitsTableLimits`.
- `pageReadSlots` refuses after its wait; the other budgets start anyway. A slot is freed only after the worker is gone.

**Never log a file name or a storage path** (the path ends in the name): a delivered link is named after its URL, which
can be a secret share token. Log the file id, type and size. `files.service-no-filename-logs.spec.ts` checks this.

## Unconfirmed settles are kept in the database (2026-12-24)

- **Settles survive a restart (2026-12-24).** The service passes a database `PaygFinalizeStore` (`src/infrastructure/payg/payg-finalize.store.ts`, table `payg_pending_finalizes`, migration `..._payg_pending_finalizes`) to `EntitlementsModule.forRootAsync`: a settle auth-service has not confirmed is saved, reloaded at boot (`PaygMeter.onApplicationBootstrap`) and sent again, then deleted. Several replicas may replay one row; auth books a hold once. The `<service>.paygFinalizeRetry*` settings set the waits.
- **A settle never waits for a restart (2026-12-24).** `PaygMeter.onApplicationBootstrap` also starts a periodic sweep of `payg_pending_finalizes`: every `<service>.paygFinalizeReplayIntervalMs` (default 60 s) it sends up to `<service>.paygFinalizeReplayBatchSize` (default 50) settles, oldest first, that no process of this service is retrying (the ones past `paygFinalizeRetryMaxPending`, or left by another replica). A sweep never overlaps itself and stops at shutdown. A booked or refused settle leaves the table; a refused one is not sent again. Replicas that sweep the same row both send it and auth books it once.

## Transcription at the monthly plan limit

The stored reason is `TRANSCRIPTION_PLAN_LIMIT_MESSAGE` and the ingestion state's `creditRefusal` is
`PROVIDER_COST_BUDGET_EXCEEDED`. The `file.transcribe_failed` event and the stateless read route still use their
balance reason codes: the shared union has no member for the plan limit yet.

## Models snapshot view

`transcription-capability.client.ts` asks connector-service for `?view=audio`. A field read from the snapshot must
be listed in that view (connector `SNAPSHOT_VIEWS`), or it arrives empty.
