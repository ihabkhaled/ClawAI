# 2026-12-30 - Apify run charges were booked before the vendor posted them

- **Before:** `ActorRunClient` booked `usageTotalUsd` as read the moment a run succeeded. On 2026-12-30 six real runs
  booked 0 or only the start fee while the vendor later charged 0.0012 to 0.016 USD each, so the per-job, per-day and
  Facebook money caps counted almost nothing.
- **Now:** after a successful run the client waits `ACTOR_CHARGE_SETTLE_MS` (12 s), reads the run again and books the
  higher of the two figures; if that read fails it books the run's `maxChargeUsd`.
- **Why a constant:** the delay is the vendor's own posting time (measured 3 to 10 s), an `invariant(provider-limit)`.
- **Cost of the fix:** each successful actor run takes 12 s longer. Actor rows are Deep research job and admin Try only.
- **Not covered:** a run that fails or times out still books what the vendor reports at that moment.
