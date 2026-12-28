# ClawAI — Frontend Utilities Reference

> All utilities live in `apps/claw-frontend/src/utilities/`. They are pure functions, never contain React hooks or component logic. Every third-party library is wrapped here before use in hooks/components.

---

## Core / Framework Utilities

### `sse.utility.ts`

**Purpose**: SSE client using `fetch()` + `ReadableStream` — NOT `EventSource` API.  
**Why not EventSource**: EventSource cannot send `Authorization` headers. SSE connections require JWT authentication.  
**Usage**:

```typescript
const stream = createSSEConnection('/api/v1/chat-messages/stream/threadId', token);
stream.onMessage((event) => {
  /* handle event */
});
stream.close();
```

**Gotcha**: SSE connections bypass TanStack Query's cache — they are fire-and-forget subscription streams.

### `logger.utility.ts`

**Purpose**: Client-side logging. It writes every entry to the in-memory log
store (which the developer log view reads) and, separately, ships entries to
`claw-client-logs-service`. It does not touch the browser console.  
**Never use `console.log`** — use this utility instead.  
**Transport**: entries buffer for 5 s, identical events inside that window
collapse into one carrying an `occurrences` count, and the result is POSTed to
`/client-logs/batch` in slices of 100. It used to buffer for 5 s and then issue
one request PER ENTRY, which is what turned a page mount into a burst.  
**Severity floor**: `logger.debug` does not cross the network in production.
The in-memory store still receives it, so the log view is unaffected.  
**Unload**: a `pagehide` handler re-sends the buffer with `navigator.sendBeacon`,
because a normal request is cancelled on navigation.  
**Never logs inside a `queryFn`** — see
[`rules/19-logging-observability-and-redaction.md`](../../rules/19-logging-observability-and-redaction.md).
Background: [ADR-089](../13-adr/adr-089-client-telemetry-batch-endpoint.md).

### `api.utility.ts`

**Purpose**: Central API call wrapper with auth token injection and error handling.  
**Note**: Most code should use repositories (which use `apiClient` from `src/repositories/shared/api-client.ts`) rather than this utility directly.

---

## Formatting Utilities

### `format-bytes.utility.ts`

**Purpose**: Converts bytes to human-readable string.

```typescript
formatBytes(1024); // "1 KB"
formatBytes(1048576); // "1 MB"
formatBytes(0); // "0 Bytes"
```

### `format-duration.utility.ts`

**Purpose**: Durations, response times and transfer speeds in the reader's units, through `Intl` (the locale is
required; negative or non-finite input reads as zero, an unknown locale tag as English).

```typescript
formatDuration(1200, 'en'); // "1s"
formatDuration(65000, 'en'); // "1m 5s"
formatMilliseconds(250, 'en'); // "250 ms"
formatSpeed(1572864, 'en'); // "1.5 MB/s"
```

`formatElapsed(ms, locale)` is a live-metric time ("0.9s" under a minute, then "1m 4s") and `formatStageDuration(ms, locale)` a stage or
latency length (whole milliseconds under a second, a dash for a negative or non-finite value). Every latency on a screen
(`formatLatency`, `formatSettle`, the per-stage and per-source times) goes through them: never write `${ms}ms` or `${s}s`.

`formatMediaClock` (`01:23`) is a position inside a media file and takes no locale.

### `code-label.utility.ts`

`codeLabel(keys, code, t)` turns a code the API sent into words through a key map
(`constants/code-label.constants.ts`, and `constants/ui-text-label.constants.ts` for file-generation status, connector
release stage, local-model role, sign-in method, runtime health, risk grade and router quality tier); a code without a key is
shown as it came. Every key in those maps is written out in full, never built from the code: a template key is invisible
to the key-reference test and prints itself when a prefix is dropped. `constants/__tests__/status-label-keys.test.ts`
resolves every key of both files, and the research run status and workflow maps, in all 13 locales. `routerProviderName(code)` is the
brand name of a router registry provider.

### `format.utility.ts`

**Purpose**: Generic formatting (numbers with separators, percentages, truncate strings).

### `date.utility.ts`

**Purpose**: Date formatting with locale support and relative time (e.g., "2 hours ago").  
**Locale-aware**: Uses `Intl.DateTimeFormat` with the user's current locale setting.

### `confidence.utility.ts`

**Purpose**: Converts routing confidence scores (0-1 float) to display format (percentage, label: LOW/MEDIUM/HIGH).

### `cost.utility.ts`

**Purpose**: Calculates estimated cost from token counts and provider pricing tables.

### `model-size.utility.ts`

**Purpose**: Categorizes model sizes from parameter count (TINY/SMALL/MEDIUM/LARGE/XLARGE).

### `string.utility.ts`

**Purpose**: String manipulation — slugify, truncate with ellipsis, capitalize, extract mentions.

---

## Model and Routing Utilities

### `model-selector.utility.ts`

**Purpose**: Logic for the model selector dropdown — groups models by provider, filters router-only models, formats display names.  
**Key function**: `buildModelGroups(models, connectors)` → `ModelGroup[]`  
**Rule**: Models with `ROUTER` role are excluded from this output (never shown to users).

### `health-status.utility.ts`

**Purpose**: Maps `ConnectorStatus` enum values to display colors and labels.

```typescript
getStatusColor(ConnectorStatus.HEALTHY); // 'text-green-500' → uses CSS var
getStatusLabel(ConnectorStatus.DOWN); // 'Offline'
```

---

## Theme and Preferences

### `theme.utility.ts`

**Purpose**: Reads/writes theme preference (light/dark/system) to `localStorage`. Applies CSS class to `<html>` element.

### `locale.utility.ts`

**Purpose**: Reads/writes locale preference. Returns `{ locale, dir }` where `dir` is `ltr` or `rtl` (Arabic = rtl).

### `preference.utility.ts`

**Purpose**: Generic user preference storage/retrieval from `localStorage` with type safety.

---

## Workspace Utilities

### `workspace.utility.ts`

**Purpose**: General workspace helpers — connector type display names, icon mapping, action verb formatting.

### `workspace-action-payload.utility.ts`

**Purpose**: Constructs action payloads for AI-triggered workspace actions (e.g., builds the body for "create GitHub issue").

### `workspace-chat-handoff.utility.ts`

**Purpose**: Handles the flow of passing workspace context into a chat thread.

### `workspace-provider-field.utility.ts`

**Purpose**: Maps provider-specific fields to the generic workspace connector form fields.

---

## Download Utilities

### `download-blob.utility.ts`

`ensureFilenameExtension(filename, mimeType?)`, `triggerBrowserDownload(blobUrl, filename, mimeType?)`, `openBlobInNewTab(blobUrl)`.

A blob URL carries no name, so any save without an explicit, extension-bearing
`download` name lands on disk as "blob" with no extension (reported 2026-09-25).
Every save path goes through `ensureFilenameExtension` (map in
`constants/download-filename.constants.ts`). Voice/video note players set
`controlsList="nodownload"` and offer a named Download button instead of the
player's own nameless download. `saveBlobDownload` (`file-download.utility.ts`)
revokes its URL after `DOWNLOAD_REVOKE_DELAY_MS`, not synchronously — a
synchronous revoke raced the download on mobile browsers.

Known limit: "View" opens the blob in a new tab; saving from that tab's own
viewer still gets a browser-chosen name. Use the Download button.

### `safe-preview-blob.utility.ts`

`toSafePreviewBlob(blob)`. A `blob:` URL is the app's origin, so every object URL of bytes the app did not compose is
`URL.createObjectURL(toSafePreviewBlob(bytes))`.

| Blob type                                                     | Becomes                    |
| ------------------------------------------------------------- | -------------------------- |
| png, jpeg, gif, webp, avif, bmp, PDF                          | unchanged                  |
| any `audio/*` or `video/*` without a `+` suffix               | unchanged (players)        |
| any `text/*` (HTML too), JSON, NDJSON                         | `text/plain;charset=utf-8` |
| everything else: SVG, XHTML, XML, JavaScript, Office, no type | `application/octet-stream` |

The bytes never change and the saved name is taken from the real type before the retype. Callers: the attachment blob,
thumbnail and picked-file hooks, generated image/video/audio and read-aloud, admin feedback attachments, the workspace
file viewer and `saveBlobDownload`. Exempt (text the app composes, saved through a link the page never keeps):
answer, Markdown, CSV and Thread exports. `lib/security/__tests__/blob-url-sinks.test.tsx` enforces the list.

Consequence: an SVG is never drawn from its bytes. A sent SVG is a file card and the workspace viewer shows its source.

## AI / Generation Utilities

### `image-generation.utility.ts`

**Purpose**: Helper for initiating image generation requests and polling for completion.

### `file-generation.utility.ts`

**Purpose**: Helper for initiating file export requests and downloading the result.

### `parallel.utility.ts`

**Purpose**: Helpers for the parallel model comparison feature — builds model pair arrays, formats comparison results.

### `search-browser-score-tone.utility.ts`

**Purpose**: Scores search result relevance and analyzes tone (informative, opinionated, neutral) for display badges.

### `escalation.utility.ts`

**Purpose**: Escalation logic — determines when to escalate to a more capable model based on quality score thresholds.

---

## Analytics / Observability Utilities

### `log-stats.utility.ts`

**Purpose**: Calculates log statistics for the observability dashboard (error rates, top modules, time series).

### `lifecycle.utility.ts`

**Purpose**: Component lifecycle helpers — safe state update check (prevents setState after unmount).

---

## Linear text scans (2026-11-29)

Text a user, a model or a fetched page controls is never read by a regex that can re-read the same
characters from many start positions. A frozen tab is a bug: the old patterns took 10 to 46 seconds
on a hostile 200,000-character input (bullets, quotes and pipes 12 to 16 s, links 10 to 12 s,
runtime sizes 46 s). Each replacement returns the same text as the pattern it replaced
(a parity test keeps the old pattern beside the new code on thousands of small generated inputs) and
finishes a 200,000-character hostile input in under 500 ms.

| File                              | Replaces                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `text-scan.utility.ts`            | `isWhitespaceChar` (the regex `\s`), `skipWhitespace`, `runLength`           |
| `char-trim.utility.ts`            | `trimEndWhere`, `trimWhere`: `/0+$/`, `/,+$/`, `/-+$/`, `/^-+\|-+$/`         |
| `markdown-link-scan.utility.ts`   | `replaceMarkdownLinks`: rewrites Markdown links and images                   |
| `markdown-line-marker.utility.ts` | `replaceLineMarkers`: `^\s*[-*+]\s+`, `^\s*>\s?` (multiline)                 |
| `atx-heading.utility.ts`          | `readAtxHeading`: the table-of-contents heading pattern                      |
| `thread-export-line.utility.ts`   | heading, bullet and numbered-item lines of the Thread HTML export            |
| `runtime-size-text.utility.ts`    | `readRuntimeSizeText`: "7.6B", "671B (37B active)" (same strings as routing) |

The shapes the scanners read live in `constants/markdown-scan.constants.ts` and
`types/markdown-scan.types.ts`. Write a new regex over such text only when it cannot backtrack (a
bounded quantifier, or one class between fixed characters), and add a hostile-input time test with
text that does not end with the closing character.

---

## Oversized markdown tables (2026-11-29)

Cut before the markdown parser, which is quadratic in table cells. Limits, CSV safety and known edges:
[large-markdown-tables.md](large-markdown-tables.md).

| File                                                                                                     | Does                                                    |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `markdown-table-limit.utility.ts`                                                                        | `shortenMarkdownTables`: finds tables in one pass       |
| `markdown-table-cut.utility.ts`                                                                          | charges each table to the document budget and cuts it   |
| `markdown-table-cells.utility.ts`                                                                        | splits, counts and truncates table lines                |
| `markdown-table-export.utility.ts`                                                                       | the CSV download (formula-safe) and the note's sentence |
| `markdown-block-scan.utility.ts`, `markdown-container-scan.utility.ts`, `markdown-html-block.utility.ts` | where code, quotes, lists and HTML blocks are           |

---

## Refused uploads and failed files (2026-12-03)

| File                             | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file-upload-error.utility.ts`   | `fileUploadErrorKey` (code + the 422 body's `reasonCodes`, else the check names in its message, to an i18n key; also the two chunked-upload codes), `fileUploadErrorKeyFromText` and `localizeUploadErrorText` (a code at the start of a stored error text; with its third argument `true` every unmapped text, coded or not (a provider HTTP body too), reads as `files.fileUploadFailed`, for upload surfaces only). `antivirus_unavailable` and `antivirus_unexpected_response` both read as "try again" |
| `extraction-error.utility.ts`    | `extractionErrorDetailKey`: video reason, archive prefix or PDF prefix (`PDF_EMPTY:`, `PDF_TEXT_NOT_STORED:`) to the localized detail; anything else stays generic                                                                                                                                                                                                                                                                                                                                          |
| `api-error-message.utility.ts`   | `resolveApiErrorMessage` now falls through to `fileUploadErrorKey` before showing a server message; its 4th argument `{ uploadSurface: true }` returns the fallback for an unmapped 4xx instead of the server text (composer, Files page through `showToast.apiError(…, { translate, uploadSurface: true })`, which then appends no field errors, and mask editor)                                                                                                                                          |
| `chunked-upload.utility.ts`      | `isFinalChunkFailure`: a 4xx other than 408 and 429 is not retried and its server session is deleted. `formatUploadSpeed` gives the amount only (`5.0 MB`, no `/s`): `files.uploadProgress.speedLabel` says "per second"                                                                                                                                                                                                                                                                                    |
| `device-user-code.utility.ts`    | `normalizeDeviceUserCode`: the `?code=` of `/agent/pair`, only `ABCD-EFGH` or null                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `composer-attachment.utility.ts` | `classifyUploadError`: `Unsupported` for 415 and for any refusal read as "unsupported type", else `Failed`                                                                                                                                                                                                                                                                                                                                                                                                  |

Constants: `constants/file-upload-error.constants.ts`, `constants/extraction-error.constants.ts`. Copy:
`mediaUi.uploadRefusal.*` and `mediaUi.attachmentState.failureDetail.pdf*` in `media-ui-translations.ts` (13 locales).

---

## Research words (2026-12-03)

| File                                 | Does                                                                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research-warning.utility.ts`        | `describeResearchWarning(s)`: a stored research warning or error to one translated sentence plus an address or host list; the stored text is never returned, an unknown one reads as `research.evidence.warningGeneric`            |
| `research-evidence-label.utility.ts` | Words for workflow mode, item source, provider kind (brand name), tools, trace phase and status; `describeResearchTraceMessage` (a sentence only for a warned or failed step); `researchRoadmapLine` (the message provenance line) |

Copy: `researchNotice.*` in `research-notice-translations.ts` (13 locales).

---

## Notes

- All utilities are pure functions — no React hooks, no side effects (except `logger.utility.ts` which batches)
- Most have no dedicated unit tests (tracked as a gap in `docs/AUDIT_GAPS.md`).
  The exceptions are the ones whose behaviour is a constraint rather than a
  calculation — `logger.utility.ts` is covered by
  `src/utilities/__tests__/logger-transport.utility.test.ts` and
  `logger-severity-gate.utility.test.ts`.
- All i18n-adjacent utilities (`locale.utility.ts`) read from `localStorage`, never from React context

## Generation concurrency refusal (2026-12-05)

`GENERATION_CONCURRENCY_LIMIT_EXCEEDED` (chat-service, per-user cap on replies in progress) is in `ApiErrorCode` and mapped in
`chat-stream-error.constants.ts` and `api-error-message.utility.ts`, so the composer shows "too many AI replies in
progress" instead of the raw server text.

## Watchdog wire format (2026-12-06)

`watchdog-wire.utility.ts` translates the security-watchdog service's words (`db-postgres`, `high`) into the admin page's
enums (`DB_POSTGRES`, `HIGH`). `security-watchdog.repository.ts` calls it once per response (alerts, heartbeats, actions), so
no page, hook or table ever sees the service's spelling. The API is reached through nginx at `/api/v1/admin/watchdog/*`.

### Watchdog watcher state and load errors (2026-12-06)

The heartbeat endpoint now returns one row per domain with a state (`active`, `idle`, `silenced`, or `unknown` when the row is
missing) and the reason a watcher is idle. `watchdog-heartbeat.utility.ts` and `watchdog-heartbeat-style.utility.ts` turn that into
the strip pill and the "not monitoring" notice; the page never says "every watcher is quiet" while a watcher is idle, silenced or
unknown. `watchdog-load-error.utility.ts` maps a failed load (401, 403, 5xx, network) to a plain message instead of an empty list.
Alert rows show an occurrence count and first/last seen; the 13-locale copy is in `security-watchdog-translations.ts`.

### Research governance: the platform-content switch (2026-12-06)

`research-governance.utility.ts` carries `platformContentEnabled` (default on) between the research-depth card toggle and the
governance API. The toggle turns off reading one public post, video or page as text in chat; the research service answers
`disabled` after its settings cache (60 s) expires. Copy is in `locales/research-governance/*` (13 locales).

### Smart router model dropdown (2026-12-10)

The smart router admin (chain entries and assistant roles) picks models with the chat's shared `ModelPicker`
(rule 71). `assistant-model-picker.utility.ts` builds its list: `assistantModelPickerGroups` keeps the chat
catalogue to what one role can run (`ASSISTANT_ROLE_PICKER_RULES`: text, vision or speech, and the providers the
routing service accepts for that role); `assistantModelFromPickerValue` turns a pick into the router's provider
name; `routingDeployments` and `deploymentPickerGroups` list chain deployments, text models only, one per model.
The admin's own plan never locks a model there, because the platform pays for these calls.
The web search planner (`RESEARCH_GATE`) offers Gemini next to Ollama since 2026-12-24, so an admin can end its list
with a backup that works while Ollama Cloud refuses (ADR-327).

### Research narration: information missing from the chat (2026-12-10)

`narration.utility.ts` renders `INFO_MISSING` ("I don't have that, searching again"): a yes/no check that the
conversation cannot answer. The copy is in `narration-translations.ts` (13 locales).

### Research governance: depth page bound (2026-12-18)

`RESEARCH_LEVEL_PAGES_MAX` is 30, the registry bound of `research.depth.pages5` that the research service now uses for its save route, so the built-in depth table (depth 5 reads 22 pages) saves unchanged. The page mirrors the service, which enforces it.

`watchdog-attack-outcome.utility.ts` also derives the attack result (`getWatchdogAttackResult`): succeeded from the event kind,
failed when no content came back, otherwise cannot prove. The badge is `WatchdogResultPill`.
Totals over many events pass `withResult={false}` to `WatchdogOutcomePill`, so one result never stands for many.
