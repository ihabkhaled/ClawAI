## Audio tokens on the PAYG wire (2026-11-29)

`PaygReserveInput.audioPromptTokens` and `PaygFinalizeUsage.audioPromptTokens` are sent to auth only
when positive, so calls without audio send the same body as before.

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
