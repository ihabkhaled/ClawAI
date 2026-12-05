# Admin credit page, and admins are never limited by a plan (2026-12-05)

## What the owner saw

An administrator's Highlight Studio job paused with "The next step needs more credit" although the wallet held
$50. Crediting the wallet changed nothing.

## Root cause

1. `payg.credit.enabled` has no row in production, so metering is off. `CreditReservationManager.reserve` applied the
   plan's per-call limits in that branch before it looked at the role. The admin had no active plan, fell back to the
   default Free plan (16,000 input tokens, $0.03 per call) and the large JUDGE step was refused with
   `PLAN_CALL_LIMIT_EXCEEDED` (HTTP 402).
2. live-service read every 402 as "out of credit" and paused the job as `CREDITS`.

## Changes

- auth-service `credit-reservation.manager.ts`: an administrator skips the plan limits when metering is off.
  Test: `never limits an administrator while metering is switched off`.
- live-service `highlight-call-failure.utility.ts`: `PLAN_CALL_LIMIT_EXCEEDED` is a refusal
  (`HIGHLIGHT_MODEL_NOT_ALLOWED`), never a credit pause. Test: `highlight-pick-fault.spec.ts`.
- frontend `/admin/credit` ("User credit" in the Admin sidebar group, `ADMIN_CREDIT_MANAGE`): add or remove credit on
  any user's wallet, any role or plan. Uses the existing `POST /admin/credit/wallets/:userId/adjust`; a minus sign
  removes credit; the reason is mandatory. Copy in 13 locales (`admin-credit-translations.ts`).

## Production data fix applied by hand (not code)

The admin's cancelled `test` plan assignment (no per-call limits) was set ACTIVE again, and the wallet was credited
$50 with two `ADMIN_ADJUSTMENT` ledger rows. The page above replaces that manual route.

No migration, no new environment variable. Deploy: restart auth-service and live-service, rebuild the frontend.
