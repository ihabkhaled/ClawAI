## Audio tokens on the PAYG wire (2026-11-29)

`PaygReserveInput.audioPromptTokens` and `PaygFinalizeUsage.audioPromptTokens` are sent to auth only
when positive, so calls without audio send the same body as before.

`quota.boughtCreditContinues` (optional, 2026-12-25): the user's bought credit pays past the token windows.
Set only when true.

## Settled holds and the client on the wire (ADR-238, 2026-11-30)

`finalizeQuota` accepts `settledReservationIds`: auth then keeps the counters and daily ledger but writes no second
usage row for a call whose credit hold already wrote one. `PaygMeter` reserve and the adapter send `clientKind` only
when it is known, so an older caller and an older server see the same bodies as before.

## Reservable research features (2026-11-30)

`ReservedFeature` is `FILE_GENERATION`, `WEB_SEARCH` or `WEB_FETCH`. research-service reserves a unit with
`reserveFeatureUsage` before the network call and settles it with `settleFeatureUsage` (`CONSUME` when the call
delivered, `RELEASE` when it did not). `recordFeatureUsage` returns no verdict, so it cannot enforce a limit; it
stays for `WEB_EXTRACT`. Type-only change: the routes and the adapter methods already existed. Deploy auth-service
first: an older auth refuses a reserve for a plan that has no rule for the feature.

`PaygFinalizeUsage.cachedAudioPromptTokens` (2026-11-30) is sent to `credit/finalize` only when positive.

## Feature access on entitlements (2026-11-30)

`UserEntitlements.featureAccess` holds the PLAN state per product feature (missing means hidden) and the plan
limits carry the monthly and lifetime Thread allowance. `resolveEntitlementFeatureAccess(ent, feature,
platformOpen)` is the one way to ask whether a user may start new work; an unreachable auth-service is a 503,
never a refusal and never a default plan (ADR-242).

## The wallet carries the per-turn ceiling (2026-12-12, ADR-296)

`paygWallet.turnCeilingMicroUsd` is optional: the ceiling chat's AUTO credit guard compares the allowance bucket with, set in
auth-service as `auth.freeTurnCeilingMicroUsd`. Absent, zero or not a safe integer means no guard; nobody keeps a copy of the number.

## Deep research money cap per job (ADR-311, 2026-12-18)

`deepResearchMaxCostMicroUsdPerJob` (optional, null for an administrator) rides beside the monthly job count in the Deep research allowance of a plan's entitlements.

## File allowances

`runWithFileAllowance` reserves a `FILE_TRANSFORM` (no tokens) or `FILE_GENERATION` slot before the work,
counts it only for a verified file and releases it on every failure. `fileReservationKey` builds the
idempotency key from the user message id, the file's position and the regenerate counter. A second delivery of
one key does no work and answers `{ allowed: false, duplicate: 'RESERVED' | 'CONSUMED' }`, once auth-service
sends the reservation's `existing` state. An unreachable
auth-service throws: the caller decides whether to fail open.

The hold carries a lease that is renewed while the work runs (`keepFeatureLease` for a caller that settles by itself), so
a repeat can tell a running job from a dead one and take the dead one's hold over. `heldReservationId` settles a slot the
caller took before instead of taking one. `releaseReason` (`HANDED_OVER`, `CANCELLED`, `BUSY`) marks a release that is
not a failure. `BUSY` is only for a part of the platform that was full or away and never got the file. An auth-service that does not know a
reason gets a plain release instead.

## A settle is never lost (2026-12-24)

`PaygMeter.finalize` no longer swallows a failure. A finalize that fails on the network or with a 5xx is queued and retried with a doubling wait (`finalizeRetryBaseDelayMs` 2 s up to `finalizeRetryMaxDelayMs` 300 s, at most `finalizeRetryMaxPending` waiting) and never given up; a 400, 404, 413 or 422 is dropped (the server will never accept it). Auth-service is idempotent per reservation, so a retry after an answer that was lost cannot charge twice. Pass an optional `finalizeStore` (`PaygFinalizeStore`) to `EntitlementsModule.forRoot` to keep the queue across a restart, call `resumePendingFinalizes()` at start and `stopFinalizeRetries()` at shutdown. Without a store the queue is memory-only and a restart loses the settles waiting for a retry. Chat, file and image-service pass a database store (`paygFinalizeStoreOver(access)`, table `payg_pending_finalizes` in each service; ids and counts only); live-service does not. With a store the meter also sweeps it on a timer (`finalizeReplayIntervalMs`, `finalizeReplayBatchSize`, plain numbers or setting functions): settles past the memory limit or left by another replica are sent oldest first, a batch at a time, never overlapping, stopped at shutdown; `sweepFinalizeStore()` runs one sweep. The three retry numbers may be plain numbers or functions read on every use (a registry setting); a zero, negative or NaN value falls back to the seeded default. `PaygMeter` has Nest lifecycle hooks (`onApplicationBootstrap` resumes pending settles, `onModuleDestroy` stops the retry timers), so a service that provides it needs no extra wiring. `EntitlementsModule.forRootAsync({ imports, inject, useFactory })` builds the meter from injected settings (chat, file and image-service read `<service>.paygFinalizeRetry*`). `finalize` also sends `codeRuns` (vendor code runs, only when positive); auth prices them at the model's code-run rate. `paygFinalizeStoreOver` skips a stored row that is not a settle (damaged JSON, no valid hold, a body that names another reservation); it is never sent and never deleted by the code, and every `loadPending` (boot and each sweep) logs one warning with the count and at most 20 reservation ids, never the stored text. The runbook `runbook-payg-credit.md` has the query that finds the same rows.

## Media quote (2026-12-24)

`PaygMeter.quoteMedia(items)` posts counted units (`imageUnits`, `videoSeconds`, `ttsCharacters`, per provider and model key, sized keys as `model@720p`) to auth-service `internal/credit/media-quote` and returns what to hold and what the user will be charged, margin included, or `UNPRICED` for an item with no price. The answer is shape-checked (`readMediaQuote`); a malformed answer throws. No caller multiplies a margin: it lives only in `auth.mediaMarginBps`.

`quota.providerCostReached` (optional, 2026-12-24, REQ-QUOTA-001): the plan's monthly usage limit on real provider cost is
reached. Only the yes/no travels; absent means not reached.

## Ollama reaches the credit meter (2026-12-25)

Before: `PaygMeter` treated `OLLAMA` as free and never asked auth, so a buyer past the plan limit was not charged for hosted Ollama. Now: `OLLAMA` is sent to auth-service like every other connector, and auth decides from the published prices (`docs/business/plan-allowances.md`). Runtimes on our own hardware stay exempt under their own names, `LOCAL` and `LLAMACPP`; routing and chat must send those names for a local Ollama runtime. `exemptProviders` still overrides the list.

## Tool fees, unheld costs and may-start (2026-12-25)

Before: the meter had no money field for vendor tool fees (chat sent them as extra prompt tokens), and a paid call that
took no hold could not be recorded or asked about. Now (auth-service first: an older one ignores the field and answers
the two routes with 404):

- `toolCostMicroUsd` on `reserve` (ALL expected vendor fees) and in the third argument of `finalize` (only fees that
  `searchCalls` / `codeRuns` do not price: one fee never goes both ways). Rounded up, omitted when 0 or with a fixed
  price. `finalize` clamps it to 100,000,000, because a refused settle would be lost.
- `recordPlatformCost({ userId, requestId, provider, model, surface, costMicroUsd, occurredAt })`, for a call that took
  NO hold. Never throws, never retries: `RECORDED`, `ALREADY_RECORDED`, `REFUSED` (conflict, out of period, validation,
  unknown user: never send again) or `KEEP` (5xx, no answer, 401, any other status, 404 without `ENTITY_NOT_FOUND`):
  the caller stores it and sends the same input again. Out of period in the first 5 minutes of the cost's month is
  `KEEP` (clock difference). `requestId` must be unique across services and users.
- `mayStart({ userId, provider?, surface?, expectedCostMicroUsd? })`, asked once before a job that takes no hold.
  `{ allowed: true }` or `{ allowed: false, reason, code }`: `LIMIT_REACHED` (402), `TRY_AGAIN` (auth away, 401, 5xx,
  404 of an older auth: it FAILS CLOSED, never say "limit reached"), `INVALID_REQUEST` (400), `UNKNOWN_USER`.
  `LOCAL` and `LLAMACPP` pass without a call.

`getEntitlements(userId, { creditPays: true })`: only for a call whose every paid step is held at the credit reserve.

## Charge-once reserve (2026-12-25)

`oncePerRequestId: true` on `reserve` is for a `requestId` that names one piece of stored work. Once that id has
been charged, auth-service answers an unmetered `ALREADY_CHARGED` hold, so redoing the work after a lost result
costs the user nothing. Sent only when true; never for a call a user can ask for again.

## Retrying a lookup

A GET that gets no response, or a 502, 503 or 504, is tried twice more (400 ms, then 1200 ms), which covers an auth-service restart. A POST is never retried. Any other answer stands.

## Models switched off on the plan (2027-01-01)

`allowedModels` never holds a switched-off row: auth-service lists those on `hiddenModels`. `planRefusedRows(ent)` returns the
rows that refuse a model as the main one, for a caller that sends the plan to routing.

## A plan row refuses a model under every name (2026-12-31)

`isModelRefusedByPlanRow(ent, providers, model)`: true when a row under any of the given provider names is off or not for the main
model. `isModelAllowedForUsage` reads one name only, so ask this first with `mediaProviderAliases` of `@claw/shared-utilities`.
