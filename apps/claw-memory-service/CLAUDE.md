# Claw Memory Service - Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

This is the Memory microservice for the Claw platform. It owns memory records and context packs.

## Ownership

- **Memory Records**: CRUD operations for user memories (summaries, facts, preferences, instructions)
- **Context Packs**: CRUD operations for context packs and their items

## Tech Details

- **Port**: 4005
- **Database**: PostgreSQL (`claw_memory`) with pgvector extension
- **Cache**: Redis (shared)
- **Message Broker**: RabbitMQ (shared)

## Tables Owned

- `memory_records` (V2: + scope/scopeRef/tags/category/priority/confidence/source/sensitivity/retentionPolicy/expiresAt/pinned/pausedUntil/qualityScore/useCount/lastUsedAt/provenanceJson)
- `memory_suggestions` (V2 — suggestion queue gated by user approval / auto-approve threshold)
- `memory_usages` (V2 — per-message retrieval telemetry)
- `memory_audit_logs` (V2 — survives memory row deletion; one row per CRUD/use/approve/reject action)
- `memory_preferences` (V2 — per-user pausedAll, autoApproveThreshold, defaultRetention, defaultExpiresInDays, redactByDefault)
- `context_packs` (V2: + scope enum/scopeRef/legacyScope/tags/visibility/isEnabled/pausedUntil/pinned/color/icon/version/templateId/ownerUserId/useCount/lastUsedAt/qualityScore)
- `context_pack_items` (V2: + itemType enum/legacyType/url/memoryRefId/isEnabled/pinned/tokenCountEstimate/compressedSummary)
- `context_pack_versions` (V2 — immutable history of pack edits; pruned at CONTEXT_VERSION_RETENTION_COUNT)
- `context_pack_usages` (V2 — per-message pack retrieval log)
- `context_pack_attachments` (V2 — many-to-many between packs and scope+scopeRef)
- `context_pack_templates` (V2 — system + user-created templates)

## V2 Modules Layout

```
src/modules/
  memory/                     # Memory CRUD + retrieval + extraction (existing, extended)
  memory-suggestions/         # NEW: suggestion queue (approve / reject / bulk / dismiss)
  memory-preferences/         # NEW: per-user pausedAll / autoApproveThreshold / defaults
  memory-audit/               # NEW: per-memory + per-user audit timeline
  memory-usage/               # NEW: usage telemetry queries
  context-packs/              # Existing, extended for scopes / visibility / attachments / versions
  embeddings/                 # Existing — backs workspace + (future) pack/memory embeddings
```

The retrieval endpoint `POST /internal/memories/retrieve` is the canonical entry point for chat-service. It returns a `RetrievalBundle` (shared-types) with scope-filtered + sensitivity-sanitized memories and pack items. `POST /internal/memories/record-usage` writes the corresponding `memory_usages` rows and emits `MEMORY_USED` events.

## V2 Sensitivity Rules (non-negotiable)

- `MemorySensitivityManager.classify(content)` runs on EVERY new memory before persistence (manual create and auto-extract).
- Hits for `aws_access_key`, `aws_secret_key`, `private_key_block`, `jwt`, `ssn_us`, `credit_card`, `google_api_key`, `github_token`, `openai_key` → verdict `REDACTED`, content is masked to `XX*****YYYY` before write.
- Masking is `maskSecrets()` (`common/utilities/mask-secrets.utility.ts`): whole text, length-preserving, only the matched span starred. It NEVER returns a preview — the old `redact()` returned `slice(0, 256)` and that stub was stored as the memory (ADR-127, rules/57). `aws_secret_key` and `credit_card` carry an `accept` check (mixed case + digit; Luhn) because the bare regex matches URL paths and order numbers.
- **The server's verdict is a floor (2026-12-03).** A client value can only RAISE a label (`strictestSensitivity`), and no
  client field switches masking off: `sensitivity: "NORMAL"` and `source: "IMPORTED"` used to store a secret in the clear.
  Create, update and suggestion approval (its `editedContent` too, so bulk approve as well) all classify the text being
  stored. An update that sends `content` or `sensitivity` classifies the resulting text (also unchanged text, so an old
  clear-text row is masked when saved again) and never lowers the stored label; an update with neither changes neither. There
  is no way to lower a label: delete the memory and create it again. Spec: `memory-sensitivity-floor.spec.ts`.
- **A private key is masked as a whole block (2026-12-03).** `findPrivateKeySpans` (`common/utilities/private-key-span.utility.ts`,
  shapes in `private-key-shape.constants.ts`) takes BEGIN through END (PEM, encrypted, OpenSSH, PGP); with no END line it takes
  the key material that follows and stops at the first ordinary word. Two armor lines with no 32-character base64 run between
  them are prose naming them: only the BEGIN line is masked. It runs FIRST in the pattern list, so no later pattern stars part
  of a body and hides the rest. Only the old BEGIN line used to be masked. Not covered: an END line whose BEGIN was cut off.
  Spec: `common/utilities/__tests__/private-key-mask.spec.ts` (also times 250,000-character hostile inputs).
- Retrieval re-masks REDACTED rows and returns them — never `content: null`.
- Limits: `MEMORY_CONTENT_MAX_CHARS` / `CONTEXT_PACK_ITEM_CONTENT_MAX_CHARS` = 250,000; JSON body limit `MEMORY_SERVICE_BODY_LIMIT` = 4 MB in `main.ts`. Frontend mirrors them in `@/constants`.
- Chat reads packs ONLY via `POST /internal/context-packs/for-chat` (ServiceTokenGuard; `userId` in every WHERE branch; attached ids + USER-scope + THREAD-scope for the thread).
- Soft hints (`password`, `salary`, `medical`, …) → verdict `SENSITIVE` with confidence < 1.
- The classifier prompt's key-shaped example is put together at run time. A literal one ships in the image and
  fails the image scan; `tools/__tests__/shipped-source-secret-shapes.test.mjs` refuses it in any workspace.
- Auto-approve from the suggestion queue ONLY fires for verdict `NORMAL` AND confidence ≥ `memory_preferences.autoApproveThreshold` (default 0.85).

## Chat saves into an existing pack (2026-09-30, ADR-134)

Two service-token routes for chat-service's AI save path:
`POST /internal/context-packs/options-for-chat {userId}` → the user's packs
`[{id, name, itemCount, updatedAt}]`, newest first, 50 max; and
`POST /internal/context-packs/:id/items/from-chat {userId, content, sourceMessageId}`
→ adds one MARKDOWN item through `ContextPacksService.addItem`, which checks
ownership (someone else's pack → 403, never created instead). Both live in
`ContextPackChatService` (the pack service is past its size ceiling).
`from-chat` is idempotent: the same text already in that pack returns the
existing item (a regenerated save turn saves again) — looked up only for the
pack's owner.

## A chat with memory off is not a memory source (SEC-006, 2026-09-30)

`message.completed` carries the thread's `useMemory`. `handleMessageCompleted`
returns before extraction when it is `false`, and treats an absent field as on
(an older publisher). Before this, turning memory off in a chat stopped
memories being injected into it but still extracted — and could auto-approve —
new memories from it. `pausedAll` (the account-wide switch) is still checked
after it. Tests: `memory.service.spec.ts` "learning from a completed chat turn".

## Media-derived text (pack §59)

**Rule (owner decision):** raw voice-note transcripts, `DERIVED IMAGE OBSERVATIONS` blocks
(`<<<BEGIN/END DERIVED OBSERVATIONS>>>`), `VIDEO:` transcript blocks, TTS spoken text and any
file `extractedText` are never stored as durable memory automatically. User-authored text stays
eligible.

**Audit (2026-09-26): holds today with no stripping code.** Auto-extraction has exactly one input:
the `message.completed` event (`MemoryService.handleMessageCompleted` → `MemoryExtractionManager.extract`).
It reads only two payload fields:

- `userContent` — the stored `ChatMessage.content` of the last USER row (chat-service
  `ChatMessagesService.publishMessageCompleted`). That is the typed text only. Attachment-only
  sends store an empty row; the attachment-only lead, the `VOICE NOTE "<name>": …` frame, the
  derived-observation block and the `VIDEO:` block are all built per request in
  `ContextAssemblyManager` / the attachment-only utility and are never persisted to the row.
- `content` — the stored assistant reply: model-authored text. It may paraphrase or quote a
  transcript (a legitimate extraction source, same as any reply), but the framed blocks live in
  the system prompt, not the reply, so a delimiter appears there only if a model echoes it.

Memory-service never receives the assembled prompt or file text: no other service POSTs
conversation or file text to it, and context-pack items only store a `fileId` reference the user
added by hand. **If you ever add an extraction input that carries assembled prompts or file text,
strip the framed media blocks at that input first** (copy the marker literals from chat-service
`constants/vision-helper.constants.ts`, `voice-note.constants.ts`, `video-delivery.constants.ts`
with a comment naming the source; no shared-package dependency) and test it.

## Imports are bounded text (rule 73, 2026-12-03)

`POST /memories-portable/import` (NDJSON) and `POST /context-packs/import` (JSON) take TEXT, parsed line by line or item by item
and capped (`MEMORY_IMPORT_NDJSON_MAX_CHARS` and `MEMORY_IMPORT_MAX_LINES`, `CONTEXT_PACK_IMPORT_MAX_ITEMS`, all under the 4 MB
`MEMORY_SERVICE_BODY_LIMIT`); they never store, decode or forward bytes as a file. They are `textOnly` entries of `tools/__tests__/upload-entry-points-scanned.test.mjs`. An import that would carry a file or
a base64 field goes through file-service instead ([rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)).

### Import validation and caps (2026-12-03)

Both imports are validated by Zod at the controller (`ZodValidationPipe`, rule 11); a malformed body is a 400 with the standard
`{ message: 'Validation failed', errors: { '<field>': [...] } }`, never a 500.

- **Context pack** (`context-pack-portable/dto/import-context-pack.dto.ts`): the field rules are the create-pack and add-item DTOs'
  own (`.shape` reuse), plus `null` for an empty `content`/`url` because the export writes null. `items` is required and capped at
  `CONTEXT_PACK_IMPORT_MAX_ITEMS` = 200 (each item is a row, a RabbitMQ event and an embedding call). One invalid item refuses
  the whole request (400, field path like `items.3.content`) before any pack is created. Only itemType/content/url/sortOrder/pinned
  are imported; `fileId`, `memoryRefId`, `isEnabled`, scope and visibility in a file are dropped. A failing item is counted in
  `skippedItems` and listed as `item <n>: <BusinessException code | create_failed>`; a driver message is never returned.
- **Memory NDJSON** (`memory-portable/dto/import-memories.dto.ts`): `ndjson` is a required string of at most
  `MEMORY_IMPORT_NDJSON_MAX_CHARS` = 4,000,000. More than `MEMORY_IMPORT_MAX_LINES` = 1,000 non-blank lines is a 400 with no DB
  call (split the file; an export can hold up to 10,000 rows). Each row is parsed with `importMemoryRowSchema` (the create-memory
  field rules, including the 250,000-character content limit); only type, content, tags, category and pinned are imported, so a file
  never picks a row's sensitivity, scope, source or expiry. A bad row is counted in `skipped` with a reason (`invalid_json`,
  `invalid_row`, `missing_content`, `content_too_long`, `invalid_type`, `create_failed`). The first `PLAN_MEMORY_ITEM_LIMIT_EXCEEDED`
  or `PLAN_FEATURE_DISABLED` ends the import: the row that hit it keeps its own code and every later line is reported as
  `not_attempted_plan_limit` (one reason, never parsed, no DB call). Response is additive:
  `{ inserted, skipped, errors, failed, stoppedReason }` (`skipped` still counts every row not imported; `failed` is the part
  whose create threw unexpectedly; `stoppedReason` is the plan code or `time_budget`).
- **Text reading** (`utilities/split-import-lines.utility.ts`): one leading UTF-8 BOM is dropped; lines end at CRLF, LF or a lone
  CR; blank lines are free; the 1,000 cap counts non-blank lines whatever the endings.
- **Round trip with the export**: the export writes `[REDACTED]` as the content of a row stored as a masked secret
  (`MEMORY_EXPORT_REDACTED_MARKER`). Import skips a row whose content is exactly that marker (`redacted`, counted in `skipped`),
  so the service's own export never creates a memory whose text is the placeholder.
- **Time budget and duplicates (2026-12-03)**: rows are created one after the other and the edge proxy's default read
  timeout is 60 s for these routes, so `MEMORY_IMPORT_TIME_BUDGET_MS` = 30 s bounds a request. When it runs out the import stops
  (`stoppedReason: 'time_budget'`) and every unprocessed row is `skipped` with reason `time_budget`; resend the same file to
  continue. A row whose exact `content` the user already has (`MemoryRepository.existsByExactContent`, any type or scope) is
  skipped as `duplicate`, so a retry after a cut, a 504 or a double click stores nothing twice; a repeated line inside one file is
  a duplicate too. A lookup that throws is a `create_failed` row. The lookup is one query per row for two forms: the text as
  sent and `maskSecrets(content).masked`, the form the create path stores for a row the classifier masks (no migration). So two
  rows that differ only inside the starred part count as the same memory: their stored text would be identical. Known limit:
  there is no unique index on `(user_id, content)` (a long TEXT column, so a unique index would need a content-hash column and a
  backfill migration), so two imports running at the same moment can both insert. No nginx change was needed: the budget is under
  the 60 s default.
- **Embedding bound**: `MemoryEmbeddingManager.embedOne` is fire-and-forget after every create; it now takes one of
  `MEMORY_EMBED_MAX_IN_FLIGHT` = 4 slots (the rest queue, a failure frees its slot), so 1,000 imported rows are not 1,000 Ollama
  calls at once. The `MEMORY_EXTRACTED` events are queue writes, one per created row, bounded by the 1,000-row cap.
- A 413 for a body over 4 MB is the standard `{ statusCode, message: 'request entity too large', timestamp }`: no request text, no
  limit value, no stack (tested through the real HTTP stack).
- Specs drive the real routes with a spy on the create calls: `memory-portable/__tests__/memory-portable.import.spec.ts`,
  `context-pack-portable/__tests__/context-pack-portable.import.spec.ts`. The context-pack import is still not deduplicated (a replay
  makes a new pack, bounded by the plan limit); the memory import is (see above).

## Baseline rules

Baseline rules for every backend service (commands, absolute rules, declarations, library wrapping, Docker rebuild, workflow phases, checklists, output format): [docs/04-backend/backend-service-baseline.md](../../docs/04-backend/backend-service-baseline.md). This file adds only what is specific to `claw-memory-service`.

## Commands

The standard commands are in the baseline; the Prisma ones for this service:

```bash
npm run migrate          # Run migrations (production)
npm run migrate:dev      # Create + run migration (dev)
npm run prisma:generate  # Regenerate Prisma client
```

## Internal embeddings routes need the service token (2026-11-27)

`internal/embeddings/*` (upsert, search, delete) take a `userId` in the body, so they require
`@UseGuards(ServiceTokenGuard)` at class level like every internal controller (rules/68). The security audit found them
`@Public()` with no guard. workspace-service sends `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>` on every call.

## Retrieval returns the user's memories, in any language (ADR-226, 2026-11-28)

- `DEFAULT_SEMANTIC_BUDGET_MEMORY` is 50 (was 5, from 15 candidates: most of a user's memories never reached chat).
  chat-service asks for 50; the context preview uses the same default, so it matches the prompt.
- Word-overlap scoring uses `common/utilities/context-tokens.utility.ts` (the chat-service copy's twin): Unicode
  words, Arabic letter forms folded. Never split on `[^a-z0-9]`.

## Context pack version list has no snapshots (2026-11-29, rules/07 item 9)

`listForPack` omits `payloadJson` (a whole pack per version; the UI never read it). One version still
returns its snapshot.

## Secret masking and model replies stay linear (2026-11-29)

- Every pre-filter pattern must stay linear on 250,000 characters, the memory content cap. The JWT shape is a
  scanner, `findJwtSpans` (`common/utilities/jwt-span.utility.ts`), not a regex: no regex can skip the restarts
  inside one long `eyJ-eyJ-...` run, and one create took about 20 s. `SensitivityPattern.pattern` is a `RegExp` or a
  `TextSpanFinder`; `maskSecrets` replaces the spans of either with the same length-preserving mask. The card
  pattern is `\b(?:\d[ -]|\d){13,19}\b`: the same matches as the old nested quantifier.
- The JSON array of an extraction reply and the object of a classifier reply are cut out with
  `outerJsonArrayText` and `firstJsonObjectText` (index lookups), not `/\[[\s\S]*\]/` and `/\{[\s\S]*?\}/`: a model
  reply of 200,000 openers with no closer took 7 to 13 s.
- Specs: `common/utilities/__tests__/secret-span-finders.spec.ts`, `json-reply-text.utility.spec.ts` and
  `modules/memory/__tests__/model-reply-parsing.spec.ts` compare with the old code and time the hostile inputs.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion wipes the user's memory data (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the ONE subscriber for that pattern here; extend it, never add a
second). Auth re-publishes the same `eventId` at +1h and +24h (`round` 1, 2), so the handler is idempotent and cheap when
nothing is left. It hard-deletes, scoped by the event's user id only, in batches of 500 (packs 100), children first, with a
2,000-turn cap that THROWS (the broker retries 3 times, then dead-letters):

- `memory_records` (with their embedding vectors), `memory_suggestions`, `memory_usages`, `memory_audit_logs` (the audit
  log is wiped too: it survives a memory row but not the account), `memory_preferences`;
- `context_packs` where `userId` OR `ownerUserId` is the user, with their items, versions, usages and attachments, then
  `context_pack_usages` the user caused on any pack and `context_pack_attachments` they attached;
- `workspace_object_embeddings` (vector rows and the 2 KB snippet).

Kept, and why: `context_pack_templates` is seeded by the service (system templates only; cloning creates a normal pack) and has no user
column, so nothing in it is the user's. Portable exports/imports are streamed, never stored. No Redis keys are keyed by user (Redis here only answers the health probe); no files are held
(pack items carry a `fileId` only; file-service deletes the file itself on the same event). A failure throws: never swallow
it in the consumer. Specs: `modules/account-deletion/**/__tests__`.
