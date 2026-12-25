# ADR-262: Every byte path of file-service is scanned, and the scan is callable by other services

- Status: Accepted (2026-12-03, owner order: "every byte anyone can hand us is scanned by ClamAV plus the multi-check
  pipeline, 100 percent"). Built and tested; deploy state is in the QA record.
- Amends: [ADR-053](adr-053-file-retention-and-zip-guardrails.md) (the ClamAV, magic-byte and
  filename checks it named ran on the upload routes only) and [ADR-221](adr-221-live-intelligence-shared-live-stream-analysis.md) /
  [ADR-251](adr-251-research-transcribes-only-media-the-user-linked.md) (the chunk and link-media routes now scan first).
- Rules: [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), [rule 69](../../rules/69-security-pass-on-every-change.md).
- QA: [file-service-every-byte-path-scanned](../qa-evidence/2026-12-03-file-service-every-byte-path-scanned.md).
- Code: `apps/claw-file-service/src/modules/files/` (`managers/file-security.manager.ts`, `services/files.service.ts`,
  the three transcription managers, `managers/chunked-upload.manager.ts`), `modules/artifacts/`,
  `common/utilities/security-verdict.utility.ts`, `app/config/app.config.ts`; the scanner itself: the `clamav` service of
  `docker/docker-compose.{prod,dev}.databases.yml` and `infra/clamav-fileservice/clamd.conf`.

## Context

The audit of 2026-12-03 found that `FileSecurityManager.runAllChecks` (filename and extension blocklist, magic bytes,
archive shape, ClamAV) ran on the upload routes and the sibling `store-*` routes and nowhere else. Five more file-service
routes took bytes anyone can influence and parsed or forwarded them with no verdict: `POST /files/extract-text` (pdfjs,
OOXML, RTF), `POST /files/transcribe-text` (ffprobe, ffmpeg, a provider), `POST /internal/files/transcribe-media` (bytes
fetched from a link a user supplied), `POST /internal/files/transcribe-chunk` (live audio) and `POST /artifacts` (hosted
text). Staged chunks of a chunked upload had no bound tied to the declared size, `CLAMAV_ENABLED=false` made every scan
report "clean" in production, and a service that held bytes of its own had no way to ask for a verdict.

## Decision

1. **One verdict, one mapping.** `throwIfSecurityRefused` (`common/utilities/security-verdict.utility.ts`) turns a
   `FileSecurityCheckResult` into the refusal every route shares: **422 `FILE_SECURITY_CHECK_FAILED`** with the stable
   reason codes, or **503 `ANTIVIRUS_UNAVAILABLE`** when the scanner is the sole failing check (fail closed, retryable,
   never the socket error). Both bodies carry the additive machine field `reasonCodes: string[]` (the failed checks' stable
   names and reason names, `antivirus_unavailable` on the 503; never a signature name, file name or content), so a client
   never parses the English message. `FilesService.runSecurityChecks` uses it (upload behaviour unchanged) and
   `FileSecurityManager.assertClean(filename, mimeType, buffer)` is the same call for routes that store nothing.
2. **Scan before any use.** `extract-text`, `transcribe-text`, `transcribe-media`, `transcribe-chunk` and `POST /artifacts`
   call the pipeline right after the base64 decode (and the cheap size and type refusals) and before any parser, workspace,
   ffprobe, ffmpeg, hold or provider. `extract-text` also runs inside `wholeFileMemoryBudget`, like every route that holds
   a file. Nothing is stored, so each scans under a **neutral name** (`document.pdf`, `recording.mp3`, `chunk.audio`,
   `artifact.txt`; `byte-scan.constants.ts`): the caller's name can be a path or come from a link and is neither stored nor
   served. The type is what the magic-byte check needs: documents by extension (PDF, OOXML), audio as the type
   `classifyReadMedia` resolved, video by extension (mp4, mov, webm, mkv), a chunk as its declared type without
   parameters (`audio/wav`).
3. **`transcribe-media` keeps its contract.** A refusal there is the route's own `200 REFUSED` answer with nothing spent,
   with two new reasons: `REJECTED` (the pipeline refused the bytes) and `SCANNER_UNAVAILABLE` (retryable). It is never a
   thrown error, which the research caller would book as a possibly billed call. A reason research-service does not know
   already maps to its generic "could not be transcribed" note.
4. **A scan other services can call.** `POST /api/v1/internal/files/scan`, service-token guarded like every
   `/internal/files` route and never routed at the edge ([rule 68](../../rules/68-internal-surfaces-stay-internal.md)).
   Body `{ filename (1..255), mimeType (1..127), contentBase64 }`, strict zod, **at most 15,000,000 bytes decoded**
   (20,000,000 base64 characters; bigger is 413 `SCAN_PAYLOAD_TOO_LARGE`, judged before any decode; the 75 MB JSON parser admits the ~21 MB body). It runs `runSecurityChecks`, stores nothing (no file, row or event) and answers
   **200 `{ clean: true }`**; a refusal is the upload's mapping above. `filename` and `mimeType` are what the caller will
   store the file under, so the name and magic-byte checks judge the same thing. plugin-service, workspace-service and
   live-service call it instead of carrying a scanner.
5. **No scan failure is logged with the file's name** (rule 73): `runAllChecks`, `runSecurityChecks` and the archive-entry
   skip log the type and size, never the name; `validateFilename` logs the extension only.
6. **Chunked-upload staging is bounded before the scan.** Staged chunks are not read or scanned until `complete`, so
   `receiveChunk` refuses (413 `CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE`) any chunk that takes the bytes staged for the
   session over the size it declared (a re-sent chunk replaces its own bytes), and `init` refuses (429
   `CHUNKED_UPLOAD_TOO_MANY_SESSIONS`) a user who already holds **10** open sessions
   (the registry setting `file.chunkedUploadMaxOpenSessionsPerUser`, default and ceiling 10, an administrator can only lower it, [ADR-301](adr-301-second-money-panel-and-first-adopters-of-the-shared-registry-module.md); it replaced a fixed constant): at most 10 x 50 MB = 500 MB per user for at most 24 h. `complete` still
   requires the exact declared size, then scans the assembled file once.
7. **Production refuses a switched-off scanner.** `AppConfig.validate` throws when `NODE_ENV=production` and
   `CLAMAV_ENABLED=false`; development and test keep the switch. The `.env` example, both installers and every compose
   file leave it at its default (true).
8. **`store-image` is validated** (`storeImageSchema`, zod): the hardening the audit noted; the scan already ran.

## Not chosen

- **A cheaper scan for live chunks** (skip ClamAV, or a second scanner). Rule 73 allows neither. The chunk route rides the
  one `ClamavClient`; after clamd has been down once, its 30 s fail-fast window makes the next scans try once instead of
  waiting 90 s each.
- **Scanning at `init` or staging each chunk through clamd.** A split payload must be scanned whole, so the single scan stays
  at `complete`; the bound above is what keeps unscanned staging small.
- **Throwing 422 from `transcribe-media`.** It would change a contract research-service already reads.
- **Failing the ffprobe "is this really a video" probe closed** (`TranscriptionReadManager.holdsRealVideo`, and its twin in
  the media manager). It runs after the scan, only decides audio versus video (the plan's video gate), and a probe that
  cannot read the bytes leaves them on the size-capped audio path. A plan-gate and cost matter, not a scanning hole; left
  alone.

## Consequences

- A clean file costs one extra clamd round trip on these routes (about 5 ms for a live chunk). While clamd is down they
  answer 503 `ANTIVIRUS_UNAVAILABLE` (`transcribe-media`: `REFUSED / SCANNER_UNAVAILABLE`), like uploads; the runbook says
  so ([runbook-clamav-unreachable](../11-runbooks/runbook-clamav-unreachable.md)).
- Stricter than before for the same bytes: a document whose bytes do not start with its type's signature, or a recording
  whose container contradicts its extension, is refused here as it already was on upload. Live chunks must carry a type
  the audio check knows (`audio/wav` is what live-service sends; a `MediaRecorder` WebM chunk without the EBML header
  would be refused).
- A production `.env` that sets `CLAMAV_ENABLED=false` now stops file-service at boot instead of accepting files unscanned.
- Not done here: a hard stop on a request that overruns while waiting for clamd on the live-chunk route (it can wait up to
  the 90 s deadline once, while the caller leaves after its own timeout).
- **The scanner behind all of it is pinned and configured (2026-12-03, architecture review V2).** file-service reads a reply
  that ends in `OK` as clean, and its `clamav` container ran the floating `clamav/clamav-debian:stable` with the image's
  default clamd configuration (production ran ClamAV 1.5.3 while the registry's `stable` was already 1.5.5).
  Measured on the real image (temporary containers, no host port; the same results on 1.5.2 and 1.5.5, re-run on the final pin): with the default
  limits (`StreamMaxLength` and `MaxFileSize` 100 MiB, `MaxScanSize` 400 MiB, `AlertExceedsMax` off) a stream above
  `StreamMaxLength` is answered `INSTREAM size limit exceeded. ERROR` (no verdict: the client refuses it), but **a member of
  an archive above `MaxFileSize` is skipped and the reply is `stream: OK`**: a zip of 153 KB holding a 150 MiB file that a
  test signature matches was `OK`, and `AlertExceedsMax yes` alone did not change it (it reports the top-level file and the
  whole scan, not a skipped member). So the old default was exposed through archives that expand past 100 MiB, today, at
  every upload size. The `clamav` service now uses the image **pinned by digest, the same `1.5.5@sha256:5d5e5c417136...` (the
  multi-arch index of `clamav-debian:1.5.5`; ClamAV 1.5.5) as `highlight-clamav`** (bump both together; a test fails when they differ), and mounts the directory
  `infra/clamav-fileservice` read-only; its command copies `clamd.conf` over `/etc/clamav/clamd.conf` before `/init` (and
  exits when it cannot, so a missing config never starts clamd with the defaults). The file keeps the image's five default
  lines and adds `StreamMaxLength`, `MaxFileSize` and `MaxScanSize` of 2147483647 (MaxFileSize never below MaxScanSize, so a
  member can only go over by taking the whole scan over MaxScanSize, which is reported), `AlertExceedsMax yes` and
  `MaxScanTime` 600000. Same zip: `Claw.Test.Big.Inner FOUND` (scanned). A 450 MB clean stream is `OK`; a stream of
  2147483646 bytes sent as one frame, the way `sendInstream` sends, is `Heuristics.Limits.Exceeded.MaxFileSize FOUND` in 4 s;
  EICAR is `FOUND`; PING answers `PONG`. The healthcheck, watchdog, `oom_score_adj -900`, volume and signature updates are
  unchanged. A recreated container is healthy in about 20 s on a volume that already has signatures (60 to 90 s when clamd
  has to load them from cold), during which scans retry for up to 90 s and then fail closed with `ANTIVIRUS_UNAVAILABLE`.
  Amended 2026-12-03: the deployer recreates this ONE service of the databases file (`--no-deps --force-recreate`, alone,
  healthy before file-service and everything else) when its compose block or `infra/clamav-fileservice` changed in the
  release; it still never applies any other service of that file, so no database can be recreated by a release. Rejected:
  applying the whole databases file, or leaving it to the operator (a pinned image or a `clamd.conf` limit that silently
  does not reach production). ([runbook](../11-runbooks/runbook-clamav-unreachable.md)). Cost: a hostile archive can keep clamd scanning up to 2 GiB
  expanded (bounded by `MaxScanTime` and the one container's CPU); before, clamd stopped at 400 MiB and answered `OK`.
  `ClamavClient` already refuses `Heuristics.Limits.Exceeded... FOUND` (422, never clean) and the `ERROR` reply
  (`UNEXPECTED`, refused). Not done: a future streaming endpoint must lift `CLAMAV_SCAN_SOCKET_TIMEOUT_MS` (30 s of silence)
  for its long scans.

## Addendum 2026-12-24: the scanner digest moved

Upstream rebuilt the `1.5.5` tag. `clamav` and `highlight-clamav` are now pinned to `1.5.5@sha256:cae7b04f62d6...`; the
digest in Consequences above is the one of 2026-12-03. Version, configuration and behaviour are unchanged.

## Addendum 2026-12-03 (Track F2): what a stored or shared file may do once it is scanned

An audit found four things the scan does not cover, all fixed in file-service, the chat-service public share route and the
frontend preview.

- **SVG (G4).** `image/svg+xml` stays an accepted upload type: it is a documented type in the chat text path
  (`application/svg+xml` is read as text), the routing modality detector and the attachment preview, and removing it would
  refuse files users send today. It is never rendered from our origin: every file-service content route
  (`GET /files/download/:id`, `download-internal`, `download`) sends only png, jpeg, gif, webp, avif and bmp inline and
  everything else, an SVG above all, as an attachment, all with `X-Content-Type-Options: nosniff`. No structure check of the
  SVG itself is added: it is never parsed or rendered by us, and as an attachment or in an `<img>` its script cannot run.
  `POST /internal/files/publish-copy` copies only png, jpeg, gif and webp (an SVG or any other image is a skipped asset, as
  an oversized one already was). The anonymous share asset route (`GET /public/chat-shares/:id/assets/:assetId`, chat-service)
  never echoes the stored type: an allow-listed raster is `inline`, anything else (a row made before this change may name an
  SVG) is `application/octet-stream` + `attachment`; every response carries `Content-Security-Policy: default-src 'none';
sandbox` and nosniff. The frontend "View" retypes the blob (`toSafePreviewBlob`: raster and PDF kept, text-like to
  `text/plain`, everything else to octet-stream) before the blob: URL, which is our origin, is opened in a tab. Later the
  same day this became the rule for every frontend object URL of bytes the app did not compose (workspace file viewer,
  thumbnails, generated media, feedback attachments, downloads), with audio, video, avif and bmp also kept
  (rules/42 item 17).
- **Stored name collision (G5).** `uniqueStoredName` (clock, `randomUUID()`, the last 120 characters of the sanitised name)
  names every file the service writes, published copies included. Two uploads in one millisecond with one sanitised name used
  to share a path, the second overwriting the first. Old rows keep their paths. The 120-character tail also keeps a stored
  name under a filesystem's 255 bytes (a 250-character file name used to end in a 500).
- **Office packages (G8).** `FileSecurityManager.runAllChecks` adds an `ooxml_package` check for the three Office types:
  `inspectOoxmlPackage` reads the ZIP central directory of the buffer (no extraction, no temp file) and refuses a macro
  project (`vbaProject.bin`), any external relationship that is not the whole hyperlink type URI (oleObject, externalLink,
  attachedTemplate, linked images, `frame`), and any package it cannot establish with certainty: ZIP64, a truncated or doubled
  end record, a comment length that does not end the file, a central name that differs from its local header, a duplicate
  name, a name with a backslash, drive, absolute path or `..`, more than 5,000 parts. FAIL CLOSED: an unreadable package is
  refused (`ooxml_package_unreadable`), because Office may open what a stricter reader cannot. Relationship parts are decoded by
  a strict tokenizer that refuses DOCTYPE, comments, CDATA, processing instructions, any `&` inside a Relationship, duplicate
  attributes and anything that is not UTF-8 or UTF-16; each is inflated under 1 MiB (16 MiB in all). The service has no XML
  parser dependency (`@xmldom/xmldom` is a root dependency only), and adding one means a lockfile change owned by the lead; if
  one is added the tokenizer should be replaced by it, keeping the same fail-closed contract and tests. The macro-enabled
  types (.docm, .xlsm, .pptm) were never in the accepted MIME list and still are not.
- **PDF:** a PDF passes the signature check and ClamAV and is parsed in-process by `pdf-parse` (pdfjs 5.4.296, past the
  font-matrix script-injection fix). Since later on 2026-12-03 it is opened with `isEvalSupported: false`, `enableXfa: false`
  and `useWorkerFetch: false` (`PDF_OPEN_SAFE_OPTIONS`), tested to leave text and rendered pixels unchanged; document
  scripting runs only in pdfjs's viewer, which is not used. A PDF's content is still not inspected for active objects.
  Also not covered: Office field codes (DDE, INCLUDEPICTURE) in `document.xml`, embedded OLE/ActiveX binaries in
  `embeddings/` and `activeX/` (they are internal and not run by us), and a ZIP crafted to be read differently by Office than by
  every reader here.
- **`reasonCodes`:** a scanner reply that was neither OK nor FOUND (`ClamScanOutcome.UNEXPECTED`) is `antivirus_unexpected_response`
  INSTEAD of `antivirus_scan`, so a client no longer reads "the scanner said something odd" as "infected". The English message is
  unchanged.

## Addendum 2026-12-03 (Track F3): a scan for a recording over 15 MB, `POST /internal/files/scan-stream`

**Problem.** `POST /internal/files/scan` takes base64 in JSON, at most 15,000,000 bytes decoded. A Live Intelligence recording
(yt-dlp, up to about 1.5 GB) is far above that, so live-service could not ask for a verdict and refused most recordings.

**Options considered.**

1. **A streaming scan route in file-service (chosen).** The recording is sent as a raw body and piped to the one `ClamavClient`
   as it arrives. Nothing is held whole, nothing is written to disk by file-service, no new service or compose change.
2. **Move Live recordings into the isolated worker** (ADR-259: the worker's `HighlightClamdClient`, its own clamd). Not chosen
   for this fix: the worker zone must not hold the shared service token and is built around Highlight's own volume and queue;
   moving Live's recordings there is a larger redesign (transport, retention, billing hooks) than the bug, and it would give
   rule 73 a second scanner for the same trust zone question. Revisit if recordings must also be transcoded in isolation.

**The contract** (live-service codes against exactly this; `FilesScanStreamController`, `ScanStreamService`):

- `POST /api/v1/internal/files/scan-stream`, `Authorization: Service <token>` (the class-level `ServiceTokenGuard` of every
  `/internal/files` route). Never routed at the edge: `location /api/v1/internal/` answers 404 in both nginx files, so no nginx change.
- Headers: `Content-Type: application/octet-stream`; `Content-Length` (required; a body with `Transfer-Encoding` is refused);
  `x-scan-size` (required, whole bytes, must equal `Content-Length`); `x-scan-media-class` = `video` or `audio`. No file name is
  read, stored or logged: a media container has no name rule.
- At most `SCAN_STREAM_MAX_BYTES` = 1,600,000,000 bytes (below libclamav's measured 2,147,483,645, ADR-259; clamd limits are
  pinned in `infra/clamav-fileservice/clamd.conf`). Over it, or a body longer than it declared: 413 `SCAN_PAYLOAD_TOO_LARGE`.
- Checks: the first 8 KiB must be a video (or audio) container (`validateMediaClassHead`, the same detectors as
  `validateMagicBytes`) and not an archive signature; then the ClamAV verdict. The filename, the archive-bomb and the Office
  checks do not apply to a media container. A head that fails is refused without sending the rest to clamd.
  **Stream-only containers (fix, 2026-12-03):** the first release asked only the upload detectors, so a Live recording over
  15 MB that live-service had accepted was refused. The head check now follows live-service's `liveMediaSniff`. Either class
  also takes: an ISO base media file of any brand list this service knows (video or M4A brands, `qt  `) and Matroska; one
  without `ftyp` (first atom `moov`, `mdat`, `free`, `skip`, `wide`, `pnot`, `junk`, `styp`, `moof` or `sidx`, with a size from
  its own header length up to the declared body size); an MPEG transport stream (0x47 at 188, 192 after a 4-byte timecode, or
  204 byte steps, five packets in a row, no reserved adaptation field control); FLV (`FLV`, version 1, no reserved flag bit,
  header size 9); AC-3 and E-AC-3 (0x0B77, a bitstream id up to 16 and no reserved codes). The `audio` class also takes a sane
  MPEG layer II or III or ADTS frame header (layer I is left out: a UTF-16 byte order mark reads as one). The extra checks are
  asked ONLY by `validateMediaClassHead`: `validateMagicBytes`, and so every upload, is unchanged. Contract tests:
  `live-sniff-agreement.spec.ts` (one row per container Live takes) and `tools/__tests__/live-sniff-stream-agree.test.mjs`
  (a new family or box type in live-service fails until it has a row). Deliberately narrower than Live's sniff: an `ftyp`
  brand in no list, an EBML document type other than `webm` or `matroska`, and headers that are not sane.
  `POST /internal/files/scan` never judged any of these: Live declares `application/octet-stream` there, which has no
  signature check (ClamAV only).
- Answers: `200 { "clean": true }`; `422 FILE_SECURITY_CHECK_FAILED` with `reasonCodes` from the same `throwIfSecurityRefused`
  (`magic_bytes`, `mime_magic_mismatch`, `zip_bomb_detection`, `archive_not_allowed`, `antivirus_scan`,
  `antivirus_unexpected_response`; a clamd "Limits.Exceeded" is `antivirus_scan`, never OK); `400 SCAN_STREAM_INVALID_REQUEST` /
  `SCAN_STREAM_SIZE_MISMATCH`; `413`; `503 SCAN_BUSY` with `Retry-After: 15` (at most 2 stream scans per process, a third is refused,
  never queued); `503 ANTIVIRUS_UNAVAILABLE` (`reasonCodes: ["antivirus_unavailable"]`).
- **No replay.** A stream cannot be resent from here, so clamd giving no verdict (down, loading, closed mid-stream, silent) is 503
  at once and the caller sends the file again. A 503 or 4xx decided before the body is read closes the connection, so the caller
  may see a socket error while still sending: treat it like the 503. A 422 is the exception: the rest of the body is read and
  dropped so the answer always arrives.
- Time: one deadline of 10 minutes (`CLAMAV_STREAM_DEADLINE_MS`; clamd's `MaxScanTime` is 600 s; ADR-259 measured 152 s for 2 GiB)
  from the first byte to the verdict. While the body is being written, 60 s with no byte moving ends the scan. After the last byte
  only the deadline applies (clamd is silent while it scans), so the 30 s socket timeout of the small-file scan does not apply
  and was not raised. A client that disconnects aborts the clamd socket.
- Memory is constant: pieces are framed and written with backpressure (a 800 MB stream grows the process by the same about 90 MB
  as a 200 MB one, see the spec). The JSON parser (`type` option) and the request-body budget leave this path alone
  (`applyBodyParsing`, used by `main.ts` and the specs); every other route is unchanged (spec: JSON routes still parse JSON).
- Never logged: a name, a byte, a signature name or the clamd reply (`ClamavClient.scanStream` keeps `infected` and
  `unexpected_response` only).

**Consequences.** Live-service switches recordings above 15 MB (or all) to this route in its own change. The semaphore is per
process: with several file-service replicas the effective limit is 2 per replica. The new route is a row in
`context/upload-entry-points.md` (16b) and an entry in the guard.
