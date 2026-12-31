# Quota: file allowances

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

- `FILE_TRANSFORM` (convert, edit, zip; no tokens) and `FILE_GENERATION` (AI-written) are daily counts, one
  `PlanFeatureRule` row per plan. Admin plan create and update take `maxFileTransformsPerDay` and
  `maxFileGenerationsPerDay` (null = unlimited, 0 = off, omitted = unchanged). On an update, `'DEFAULT'` deletes the
  rule, so the registry default applies; the catalogue seeder never writes it back.
- A plan with no rule (one created with no number) gets the registry default (`settings/file-quota.settings.ts`), not a refusal.
- Callers reserve before the work, consume only a verified file, release on failure, with the key from
  `fileReservationKey` (`@claw/shared-entitlements`).
- `reserveWithinLimit` and `reserveWithinCaps` return `existing`: null for a new hold, RESERVED for a run in flight,
  CONSUMED for a delivered one. `consume` and `release` answer false when they changed nothing.
- **Release with a reason when the work did not fail** (`FeatureReleaseCause`): `HANDED_OVER` (another hold counts the file),
  `CANCELLED` (the user stopped it) or `BUSY` (a part of the platform was full or away and never got the file; stored as `CANCELLED`).
  A release with no reason is a failure.
- A failed file costs no daily slot. Instead `auth.fileFailuresPerHour` caps RELEASED runs of both file features per user in
  the last hour; past it `reserve` refuses with `window: 'HOUR'` (a used-up day says `DAY`). A redelivery of a running or
  delivered request still passes. Administrators and users with no plan are not capped.
- **The tokens of a failed file try come back when it was our fault (ADR-319, 2026-12-23).** `features/settle` takes a `code` with RELEASE; it is
  stored in `feature_usage_records.release_code` and the hold gets `try_refund_state = PENDING` when `fileTryEndVerdict` (`@claw/shared-types`) says the
  code is ours. `finalize` takes an optional `chargeId` (`filetry:<userMessageId>:<regenerateCounter>:<tag>`, at most 128 characters, no colon in a
  part) and then writes one `token_call_charges` row in the same transaction as the ledger. `POST internal/quota/features/refund-try`
  (`FileTryRefundService`) refunds the whole turn from those rows: the verdict is over every hold of the turn (any CONSUMED: nothing; any RESERVED:
  `PENDING`; all released with codes of ours: refund), then per row Redis first (`GIVE_BACK_TOKENS_LUA`: marker `quota:refunded:<rowId>`, windows that
  still exist, floor 0) and then the database claim (`refunded_at`, `token_usage_ledger.total_tokens` down, `refunded_tokens` up). Never edit
  `weighted_usage_records`: it is the real provider cost. A credit-paying user goes through `CreditJobRefundService` (reason `NO_FILE`). The sweeper
  (`FileTryRefundSweeperService`) finishes PENDING holds; `auth.fileTryRefundsPerHour` caps refunds per user and hour. Answers: `REFUNDED`, `NOT_OWED`,
  `PENDING`, `CAPPED`.
- `__tests__/file-allowance.contract.spec.ts` runs the shared adapter and file-generation's own caller against the real
  controller over HTTP. Change a reserve or settle field there first.
- **Lease** (file features only): a caller that reserves with `leaseOwner` renews through `features/renew` within
  `auth.fileReservationLeaseSeconds`. A repeat of the request gets `existing: RESERVED` while the lease lives, and takes
  the hold over (`takenOver`, same id, no second slot) once it ran out. A settlement that names a `leaseOwner` works only
  for the run that still has the lease; one without it (file-generation, after the hand-over) always works.
- **Token holds**: `reserve` with a `requestId` keeps a hold in Redis (`quota:hold:<id>`), and `finalize` or `release`
  with that `reservationId` settle it once, against the day, week and month it was taken in. Any job that may outlive a
  restart or midnight uses it. Without the id the current periods move, which is right only for a short call. The Lua is
  proven by `TOKEN_HOLD_REDIS_URL=redis://<throwaway> npx vitest run src/modules/quota/__tests__/token-hold.spec.ts`.
- A hold never settled is released on the user's next file reservation after `auth.fileReservationStaleSeconds`.
- Platform media hand-back takes no slot; it is charged through the existing token metering.
