# ADR-257: Highlight jobs use the user's daily token allowance

- Status: Accepted (2026-12-02), amended 2026-12-03 (billed picks of one user are serialized)
- Amends: [ADR-237](adr-237-highlight-studio.md) (a Free job's picks touch no user quota),
  [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md) (an unusable reply is never counted for the user, now
  also in tokens) and [ADR-255](adr-255-a-failed-judge-is-replaced-not-failed.md) (a quota answer still pauses, now with its
  own reason)

## Context

Owner decision (2026-12-02): Highlight jobs consume the user's daily token allowance, for every plan. A user can have jobs
left in the month and still be stopped because the day's tokens are used.

What was true before, read from the code and not assumed:

- **Chat meters tokens in one place.** Before a call, chat reads the user's windows from auth-service's entitlements (day,
  and the week and month where a plan sets them), the tightest one decides, and a reply below the smallest useful size
  (`MIN_USEFUL_OUTPUT_TOKENS`, 64) is refused (`QUOTA_DAILY_EXCEEDED`, `QUOTA_WEEKLY_EXCEEDED`, `QUOTA_MONTHLY_EXCEEDED`).
  After the call, `recordUsage` sends auth `POST /internal/quota/finalize` with `estimatedTokens: 0` and the reported
  input and output tokens; auth adds them to every window and to the durable ledger. The wallet's credit hold is a
  separate thing and does not decide which tokens count.
- **A billed Highlight pick already behaved like chat.** `HIGHLIGHT_MODELS` is in chat's
  `INTERNAL_GENERATE_PLAN_GATED_SURFACES`: chat checks the windows before the call and, once live tells it to CHARGE a usable
  reply (`generate/settle`, ADR-250), counts the reported tokens. An unusable reply is released and counted 0. A quota
  refusal reached live as `QUOTA_*` and paused the job with `CREDITS`.
- **A Free pick used no tokens at all.** Chat's `platformPaid` path reads and counts no user quota (ClawAI pays the
  provider), so a Free job never touched the allowance.
- Auth's `reserve`, `finalize` and `release` carry no idempotency key. `reserve` is atomic on the day window (INCRBY, then
  compare) and moves the other windows without checking them.

## Decision

### 1. Which tokens count, and who counts them

The same rule as chat, so nothing is counted twice and nothing is missed:

| Call                                                    | Counted on the user's windows                                                                                          |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A billed job's judge or copy pick (non-Free)            | By chat, as today, at CHARGE of a usable reply. Live adds nothing. The wallet charge is unchanged                      |
| A Free job's judge or copy pick (platform-paid)         | By live, through auth's reserve, finalize and release (below). ClawAI still pays the provider; the wallet is untouched |
| Platform calls (research, sheet viewing, transcription) | Never: they are not the user's picks                                                                                   |
| An unusable, failed or never-sent reply                 | Never (ADR-250)                                                                                                        |

Tokens are the provider's reported usage, input plus output, as chat counts a reply. Gemini's hidden thinking is not added
(the owner has not decided to bill it); a missing report counts 0, as in chat.

### 2. A Free pick holds, settles and gives back (live, API role only)

`HighlightPlatformPickManager` holds the call's largest size (prompt at 3 characters a token, 2,000 tokens a sheet, every
allowed output token, a Gemini pick's thinking room) before each dial, with `HighlightTokenMeterManager`
(`highlights/tokens`, `HIGHLIGHT_TOKEN_METER_PORT`). The counter is auth's, never live's: `reserve` is the one atomic
check, `finalize` replaces the hold by the real usage once the reply is recorded and usable, `release` gives it back for
anything else. The worker has no secret and no route; it reaches this only through the gateway.

Because auth's three calls are not idempotent, live keeps one row per attempt in `highlight_token_holds` (migration
`20261202130000`, additive: the enum value `TOKENS` and this table) and writes the row **before** each call:

- `PENDING` (row written, auth not asked) then `OPEN` (auth counted it), `SETTLING` (usage claimed, written before auth is
  told) then `SETTLED`, or `RELEASED`. Only the holder that wins a conditional update calls auth, so a replay, two
  replicas, the sweep and a delete can race and each transition still happens once. A call whose answer is lost is made at
  most once: the worst case is an estimate that stays counted until the window resets, never a second count and never a
  free call.
- The key is the attempt's request id (`<id>`, `<id>:repair`, `<id>:f1`, `<id>:f2`, the ADR-255 attempt ids). A live holder
  of the same attempt is `HIGHLIGHT_INVALID_STATE` (retried); an earlier generation's or older than 15 minutes is recovered
  first. A replay of an answered call is answered from its record before anything is held.
- No foreign key: the row outlives its job until the hold is given back. A sweep (60 s, `api` and `all`) settles an
  abandoned `OPEN` hold from the call's stored record, or gives it back, and does the same for a job that is gone or
  stopped. Deleting a job gives its open holds back at once (best effort; the sweep covers the rest).
- The week and month windows are read first (entitlements), as chat reads them; the hold must fit every enforced window.
  An empty window is a pause, a meter that cannot answer is `HIGHLIGHT_BILLING_UNAVAILABLE` (503, retried): never a pause
  and never "free". An administrator is recorded but never refused.

### 3. A new job does not start on an empty window

`POST /highlights/estimates` and `POST /highlights/jobs` answer **409 `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED`** when the
tightest enforced window has less than 64 tokens (or a window is switched off). Administrators and unlimited plans are
never refused, and an answer with no quota figures does not refuse (the hold before each call still decides). A repeat of an
accepted create returns its job first, as always.

### 4. Mid-job: pause with `TOKENS`, resume when there is room

An empty window (a Free hold refused, or chat's `QUOTA_*` for a billed pick) pauses the job with the new reason `TOKENS`
(the status stays `PAUSED_CREDITS`; the reason is what says why). It keeps everything it finished, counts nothing against
the monthly job limit and changes no approval. `CREDITS` is the wallet only. A resume of a `TOKENS` pause needs room in the
window, else the same 409 code; the other reasons are not held back by it. Another user's job is a 404 as always.

### 5. The estimate shows the figure

`HighlightEstimateResponse.dailyTokensEstimate` (optional): about the most daily tokens the picks' calls use, from the
estimate's call plan with repairs, for every plan (a Free job uses tokens too). A figure, never a price.

### 6. Screens

The price step shows the figure; the paused panel for `TOKENS` says the day's tokens are used and nothing is lost, links to
the plans and offers Resume without asking for an amount (the approval is unchanged); the 409 has its own sentence. All
strings exist in the 13 locales. The `CREDITS` sentence no longer names the plan allowance.

## Consequences

- A Free user with an empty day cannot start a job, and one whose day runs out is paused instead of failed.
- The hold of a Free call is sized at its largest, so a user with less room than that (but enough for the real usage)
  pauses early. A billed pick has no such margin: chat clamps its output to the room.
- Only the Free path is atomic on the day window (auth's reserve). A billed pick keeps chat's check-then-count; the
  amendment below serializes the billed picks of one user so two Highlight jobs cannot pass the same last room.
- Week and month are checked at hold time but moved without a check by auth's `reserve`.
- Deploy order: the migration is additive and safe before the code; `live-service` (one image, both roles), then the
  frontend (an older frontend shows a `TOKENS` pause with the credit sentence). Chat and auth are unchanged.
- Rollback: an older live-service never writes `TOKENS` or reads the table; rows left in `highlight_token_holds` are
  harmless, and open holds stay counted until the window resets.

## Amendment (2026-12-03): billed picks of one user run one at a time

Closes the open risk above, on live-service's side only (chat and auth are unchanged).

- **What races.** Chat checks the user's windows before a billed pick's provider call and counts the reply only at its
  CHARGE (`generate/settle`), live's last step. Two billed picks of one user whose calls overlap both read the same
  room, so a day with room for one reply could take two.
- **The turn.** `HIGHLIGHT_PICK_LEASE_PORT` (`highlights/tokens`, `HighlightPickLeaseService`, API role) is a Redis key per
  user (`highlight:pick-lease:<userId>`, `SET NX PX`, released by a compare-and-delete script). `HighlightPickedCallManager`
  holds it for each billed dial (reserve, call, record, charge or release, so chat's check and its count sit inside one
  turn) and for the charge of a replayed reply whose charge was still pending. Free picks never take it: they are atomic
  already. Picks of different users never wait for each other.
- **Bounds.** The turn expires after 12 minutes (chat's 10-minute call timeout plus the settle tries), so a dead holder
  never blocks a user longer. A waiting pick gives up after 10 minutes (the call timeout) and when its job is stopped;
  it holds no wallet reservation while it waits. A turn that cannot be had (timeout, abort, Redis unable to answer) is a
  transient failure: the unit is retried, never a free pass and never a pause.
- **What it does to a job.** The empty-window answer is the same: the second pick now sees the first one's count and
  pauses with `TOKENS`. A billed job's picks (a judge wave runs up to 10 units at once) now call the provider one at a
  time per user, so a billed job takes longer than before when its wave is wide. A pick that waited re-reads its stored
  reply before dialling, so a repeat of an answered request id never dials a second time.
- **Remaining honest limit.** Only Highlight picks are serialized. A chat message of the same user at the same moment
  still reads the same room as a Highlight pick (and the other way round), exactly as two chat messages can today. Week
  and month windows keep the limit above.
- **Proof.** `models/__tests__/highlight-billed-pick-turn.spec.ts` (two concurrent billed picks with room for one: the
  control without the turn overruns the day, with it one is answered and one pauses on `TOKENS`),
  `tokens/__tests__/highlight-pick-lease.redis.spec.ts` (real Redis, skipped without `HIGHLIGHT_REDIS_SPEC_URL`).
- **Two defects found by auditing the cost records (same day).** (1) A pick whose job was stopped between the check at
  the top of `invoke` and the dial wrote a phantom `highlight_provider_costs` row (the 50,000 micro-USD unknown figure,
  counted against the day and the user's unpaid limit) for a call never sent; the chat client now sends nothing and
  answers `NOT_SENT` when the signal is already aborted, and the existing path discards the row. (2) The re-read above.
  No migration. The rest of the audit (no defect, cases checked) is in the QA record
  `docs/qa-evidence/2026-12-03-highlight-pick-turn-and-cost-audit.md`.

## Alternatives rejected

- A second token counter in live: two answers to "how many tokens today".
- Making chat count `platformPaid` calls: it would couple the platform-cost rule (ADR-237) to the quota, and chat has no
  replay for these calls; live knows the record and the unusable reply.
- Holding for billed picks as well: chat already counts them at CHARGE, so it would count twice.
- A Postgres advisory lock for the turn: a session lock needs one pinned connection for a call of up to 10 minutes, and a
  dead holder would hold it until the connection drops; a Redis key with a TTL bounds a dead holder by itself.
- Serializing by room (skip the turn when the day has plenty left): needs a window read that is itself racy; not decided.
- Billing hidden thinking, or a new wallet charge: not decided by the owner; nothing new is billed. Decided on
  2026-12-31 by [ADR-357](adr-357-the-user-pays-for-thinking-once-on-every-provider.md): thinking is billed and counted as output.
