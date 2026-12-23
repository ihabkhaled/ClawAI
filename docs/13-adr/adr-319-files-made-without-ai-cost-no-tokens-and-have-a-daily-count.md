# ADR-319: Files made without AI cost no tokens and have a daily count

- Status: Accepted
- Date: 2026-12-22 (amended 2026-12-23: a try that ends through our fault gets its tokens back too)

## Context

Converting a picture or merging PDFs uses CPU and disk, not a model, so charging tokens for it would be wrong. Leaving it
unlimited would let one account keep the small server busy. [ADR-110](adr-110-daily-ai-file-allowance.md) already counts
AI-written files per day.

## Decision

- **A second daily feature, `FILE_TRANSFORM`**, beside `FILE_GENERATION`. The numbers per plan are in the
  [plan allowances](../business/plan-allowances.md) and are edited in the admin plan form. A plan with no rule uses a
  registry default. Model work inside a file turn (an edit plan, the summary of a platform link) is still paid in tokens: it
  goes through the chat's own call path as the user's call (`FileHelperModelManager`), so it is held, counted and charged like
  any answer. The owner allowed this on 2026-12-22. It never takes a daily file slot.
- **Reserve, then settle.** A slot is held before the work, used only when a checked file is stored, and given back on
  any failure. A failed file costs no daily slot; whether its tokens come back is the amendment below.
- **One slot per file delivered.** Two formats are two slots.
- **The key comes from server facts**: the message, the operation and the regenerate counter. A redelivered event never
  counts twice; a real regenerate does.
- **Failures have their own cap.** Free failures would allow endless failing jobs, so `auth.fileFailuresPerHour` limits
  them per user and hour, for both features together.
- **One place takes the slot.** The service that does the work reserves: `FileSlotManager` of file-service for conversions, links and
  archives, chat-service for a file a renderer makes. A retry takes the allowance its job was made under. A stop by the user or a
  hand-over to another hold gives the slot back with a reason and is not a failed file. Neither is a file that never
  reached a worker or scanner of ours that was full or away; one that was started and ran out of anything is.
- **Holds expire.** A crashed run's hold is freed on the user's next file request after `auth.fileReservationStaleSeconds`.
- **When only the count cannot be taken**, the work runs uncounted, as ADR-110 decided. When the user's permission cannot
  be read, the work is refused, so a full auth outage stops conversions.

## Amendment 2026-12-23: our fault means the tokens come back

The owner decided: when **our own fault** means that no file comes out, the user gets the AI tokens of that try back, not
only the daily place. The tokens were charged as the user's call by the model that wrote the file (ledger context
`FILE_GENERATION`) and by the model steps inside a file turn (office edit plan, platform summary).

- **One pure rule** (`fileTryEndVerdict`, `@claw/shared-types`, with a table test over every `FileErrorCode` and every code of ours, so a new
  code cannot be forgotten). **Ours**: `BUSY`, `ABANDONED` (our service restarted or the run died), `INTERNAL_ERROR`, `WRITER_FAILED`,
  `NO_CONTENT`, `CANNOT_WRITE` and `EMPTY_CONTENT` (the model we chose returned nothing usable), `CONVERSION_FAILURE`, `STORAGE_TIMEOUT`,
  `VERIFY_FAILED`, `SCAN_REFUSED` and `SCANNER_UNAVAILABLE` (the scanner refused what our model wrote, or was away), `TIMEOUT`,
  `ENGINE_UNAVAILABLE`, `CONVERSION_FAILED`, `STORAGE_FAILED`. **Not ours**: `CANCELLED` (Stop), `HANDED_OVER`, `WRITER_DECLINED`,
  `TOO_LONG`, `CONTENT_TRUNCATED`, `SOURCE_SCAN_REFUSED` (a virus in the user's own upload) and every other file error code (corrupt,
  locked, too big, plan limit, permission, unsupported). An unknown or missing code is never refunded.
- **The turn decides, not one format.** Any `CONSUMED` hold of the turn (a file was delivered, even one of two formats): no refund.
  A hold still `RESERVED`: wait. Every hold released and every code ours: refund. A turn that answers with useful text instead of a
  file (a hand-over) keeps the answer's tokens; only the failed file try is refunded.
- **Exactly what was charged, by name.** Every call of a file try carries the request id
  `filetry:<userMessageId>:<regenerateCounter>:<tag>`; auth-service records each such call in `token_call_charges` (id, tokens, the three
  window keys), and the call returns only once that row is saved, so a charge can never land after the try was refunded. The refund moves only those rows. It is idempotent per row (a Redis marker, then a database claim), never above what was
  charged, floored at zero, never across users, and never into a window that has rolled over (a key that is gone is skipped).
  `token_usage_ledger.total_tokens` stays the net figure and `refunded_tokens` shows the correction, so the usage view says "used" and
  "refunded" honestly; `weighted_usage_records` keep the real provider cost, so admin cost statistics are unchanged.
  The billing page's usage page shows `refunded` under the day, week or month bar it belongs to, only when it is more than 0
  ("1,078 tokens given back: a file could not be made because of a fault of ours", plural forms and digits per language, 13
  languages); an answer without the field (an older auth-service) reads as 0. The live modal and the admin per-user view do not
  show it. The user's credit history shows a `NO_FILE` refund by its ledger kind ("Refunded after a provider failure"), the
  same as a Highlight refund; the English `reason` text is for audit and is never shown.
- **Credit users** get it from the existing job refund (`CreditJobRefundService`, reason `NO_FILE`: "Refund: no file was made") on the
  same request ids; an open hold is settled first and the answer is `pending` until it is.
- **A failed refund never fails the turn.** The release stores the code and `try_refund_state = PENDING` on the hold; a sweeper in
  auth-service (`FileTryRefundSweeperService`, every 15 s, behind a Redis lock) finishes every PENDING hold after a grace delay. The chat
  asks at once and says "nothing was charged" (13 languages) **only** when auth-service answers `REFUNDED`.
- **Abuse.** A user cannot cause our fault on purpose for free output: the text of a failed try is never shown (only the platform's own
  words, or the one-sentence reason where our own prompt asked the model for it); a writer's own refusal is shown, so it stays charged
  (`WRITER_DECLINED`); a user's own scan failure, Stop and broken file are never ours. Refunds have a cap of their own,
  `auth.fileTryRefundsPerHour` (10 per user and hour): past it the answer is `CAPPED` and the tokens stay charged.
  `auth.fileFailuresPerHour` still bounds the repeats of failed runs.
- **Not covered**, and said so: the free credit-connector request count (ADR-142) of a refunded call; translation jobs (file-generation-service
  meters those itself); a turn whose model was charged but where no file hold was ever taken; a refund followed by a user retry that then
  delivers a file costs us that one model call.

## Consequences

- file-service, chat's link step and file-generation-service all use `@claw/shared-entitlements`, so the rules live once.
- The database enum has a new value. An older auth-service image cannot read rows that hold it, so the value lands one
  release before the rows: a rollback of this feature needs nothing. Only going back further needs an SQL file ([auth-database-schema](../06-data/auth-database-schema.md)).
- A platform video or song handed back takes no slot; [ADR-320](adr-320-platform-audio-and-video-are-handed-back-behind-an-admin-switch.md) limits it.
- A broken reserve route gives free files for as long as it lasts. The worker's queue still bounds the load.
- The 2026-12-23 amendment is additive in the database (one table, five columns, no enum value), so an older image reads every row.
