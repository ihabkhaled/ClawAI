# ADR-255: A judge or copy pick that cannot answer is replaced for the rest of the job, not failed

- Status: Accepted (2026-12-02)
- Amends: [ADR-237](adr-237-highlight-studio.md) (a picked model is never substituted) and
  [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md) (who pays for what a failed call cost)

## Context

A real production job (2026-12-02, Free plan, three OpenRouter `:free` judges) FAILED at the AI judges stage with
`HIGHLIGHT_MODEL_QUORUM`. chat-service's log: OpenRouter answered 429 "google/gemma-4-31b-it:free is temporarily
rate-limited upstream" for two of the picks (in under a second, `CLOUD_PROVIDER_UNAVAILABLE`, four attempts each), and
the third pick answered with a body nobody could read, twice (`HIGHLIGHT_MODEL_REPLY_INVALID`). Nothing fell back.
The engine asked the same models again (8 tries over about 26 minutes for an outage code, none for an unreadable
reply) and the quorum rule then failed the whole job.

Normal chat and Threads already behave differently: a picked model that fails is replaced by up to two substitutes
(`PICKED_MODEL_MAX_FALLBACKS`, chat's picked-model fallback) and a Thread role walks a candidate queue
([ADR-181](adr-181-thread-generation-heals-itself-by-failure-class-and-resumes-at-the-failed-phase.md), ADR-183). Highlight said "no other model is ever
substituted", which was right for money (the user approved an estimate for the models they chose) and wrong for a
model that simply cannot answer.

Owner decision (2026-12-02): keep the `:free` models listed, and make a failed judge fall back automatically to
another model.

## Decision

### 1. When a pick is replaced

A pick is replaced only when the failure is the pick's own: its provider or model answered with an error, timed out,
ran out of credit at the provider's account, or wrote nothing usable after chat's own retries and the one repair
(ADR-250). The signal is `HighlightModelFailure.pickFault` (a code, never provider text), set from chat's code
(`HIGHLIGHT_CHAT_PICK_FAULT_CODES`: `CLOUD_PROVIDER_UNAVAILABLE`, `CLOUD_PROVIDER_ERROR`,
`CLOUD_PROVIDER_REQUEST_FAILED`, `PROVIDER_RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `PROVIDER_MODEL_UNAVAILABLE`,
`PROVIDER_REQUEST_TOO_LARGE`, `PROVIDER_CREDIT_EXHAUSTED`, `MODEL_IDLE_TIMEOUT`, `MODEL_HARD_CEILING`, the empty and
no-answer codes) or from "the reply was unusable twice" / "this pick keeps failing the job" / "three dials of one id
used up".

It never swaps for: a plan refusal (`HIGHLIGHT_MODEL_NOT_ALLOWED`, not priced, not vision), a quota or credits answer
(those still pause the job with `CREDITS`), our meter or billing being unavailable, a spent platform budget or the
user's daily limit of unpaid calls, or chat, auth, the catalog or a price being unreachable (those are outages the
engine waits out, ADR-250 point 4). Another model would meet the same thing, and the real reason must stay visible.

### 2. How: one gateway manager, per attempt ids, two replacements at most

`HighlightPickFallbackManager` (models module, API role only) sits in front of `HighlightPickedCallManager`, so
JUDGE and COPY (both use the pick manager) share it and the worker holds nothing new. A pick has at most 2
replacements. Each model is asked under its own request id: the pick keeps `<id>`, replacement N is `<id>:fN`
(the repair of any of them still appends `:repair`; the request id bound dropped from 120 to 118 characters so
`118 + 3 + 7` fits auth's 128). So the stored reply (`highlight_model_calls`), the spend reservation, the chat hold and
the platform's "3 unpaid dials per request id" count are all per attempt, and a repeated request id finds the recorded
reply of whichever model gave it and dials nothing.

The replacement is stored in `highlight_pick_replacements` (migration `20261202120000`, additive; unique per
`(job, position, sequence)` and `(job, provider, model)`; the worker role gets no grant). It holds for the rest of the
job: later units of that pick go straight to the model that stands. Two holders racing for one sequence agree on the
first writer; a model another pick of the job took first is skipped.

### 3. Which model: the platform's chain, then what the user may pick

In this order, every candidate passing the same admission as a pick (exposed, own published price and never a
stand-in, plan and cost class, `HighlightModelAdmissionManager`):

1. the entries of the job's pinned platform text chain (`platformModelChains.text`; the vision chain first when the
   pick reads images);
2. every other chat model connector-service offers (`EXPOSED`, kind `CHAT`, no media output), at most 40 asked at once.

Never a model used by another pick or replacement of the job, never one on a connector the health snapshot reports
DOWN. After a provider-level failure the failed provider's other models go behind the other providers' (the OpenRouter
429 is per model, so they are not removed); `PROVIDER_CREDIT_EXHAUSTED` removes the provider for this decision.
**A pick that reads images is replaced only by a model that reads images** (the brief said "prefer"; a judge's frame
claim counts only when it was sent the image, so a blind stand-in would make the claim count wrongly). A pick that
does not read images may get a seeing replacement, which is sent no image: the estimate stays what the user approved.

### 4. Money

- **A Free job** (platform-paid, owner 2026-11-30): ClawAI pays the replacement inside the existing rules, unchanged:
  `HighlightPlatformBudgetService.reserve` before each dial (the Free daily cap, the other daily cap, 3 dials per
  attempt id), a `highlight_provider_costs` row per dial, `charged_micro_usd` never moves, and nothing pauses. The
  catalog candidates are tried cheapest first. A spent daily budget is `HIGHLIGHT_CAPACITY` (not a pick fault): no
  further dial, no further swap.
- **A billed job**: the replacement may not be dearer than the model that just failed. The bound is the existing
  one pricing function (`maxCallMicroUsd`) at the size of this very call, compared on both models' own published
  rates, so the hold, the job's cap and the estimate the user approved still bound the cost (the bound only ever
  shrinks: replacement 2 is held under replacement 1). Catalog candidates are tried dearest-first among those that
  qualify (closest to what the user chose). If none qualifies the unit fails as before.
- **Unusable replies stay the platform's cost** (ADR-250), for the pick and for every replacement; no user is charged
  for a model that returned nothing usable (`settlement: "CALLER"`, `RELEASE`). The per-job and per-user unpaid
  limits apply per model and per user.

### 5. Edge: nothing left to ask

When two replacements have failed, or no candidate qualifies, the unit ends at once instead of waiting out the outage
window: a provider failure becomes REFUSED with the failure's code (`HIGHLIGHT_MODEL_UNAVAILABLE`), an unusable reply
stays `HIGHLIGHT_MODEL_REPLY_INVALID`. The stage then fails with the existing `HIGHLIGHT_MODEL_QUORUM` only when too
few picks finished (a pick whose units were all replaced and answered counts as finished). The precise detail is
codes only: the failed units' `error_code`, the `highlight_pick_replacements` rows (who replaced whom, why, from
where) and the log line `no model could answer a pick` (job, position, replacements used, reason code). No new
`HighlightErrorCode` was added: the frontend maps every code to a translated message and U / P2 own those strings.
If the catalog, the plan or a price cannot be read the unit is retried (TRANSIENT), never failed as "no model".

### 6. What the user sees

`HighlightJobModelView.replacedFrom` (additive, optional) is set when a pick was replaced; `provider` and `model` are
then the model that answers for it, so the existing "Judged by" list shows the real model with no frontend change.
A vote given by a replacement says so in `highlight_votes.details.answeredBy` and the clip's vote list shows that
model. A unit answered by a replacement is `DEGRADED` (the engine's word for "used a fallback"), so the stage ends
DEGRADED.

## Alternatives rejected

- **Replace in the engine** (retry a unit with another model). The engine knows nothing of prices, plans or admission,
  and the worker must hold no secret and make no catalog call. The gateway already owns all of it.
- **Rewrite `highlight_job_models` in place.** It is what the user approved and what the estimate priced; it has
  per-job unique keys, no history, and a vote cast earlier would change its author.
- **Wait out a rate limit** (ADR-250's 26 minutes for a pick). Right for chat or auth being down, wrong for one free
  model that is rate-limited: the wait failed the job.
- **A replacement dearer than the pick, for a billed job.** It could pass the cap the user approved.
- **Fall back for every failure.** A plan refusal or an empty wallet would be hidden behind another model's answer.

## Consequences

- Deploy: live-service only (migration is additive; the worker image is the same). chat-service is unchanged, but
  ADR-250's rule still holds: chat before or with live.
- A user's job can now be judged by a model they did not choose. The job view says so (`replacedFrom`) and the stage is
  DEGRADED. A frontend wording for "replaced X" is not added here; see the QA record's open items.
- A seeing pick with no seeing candidate is not replaced (the unit fails as today).
- **Known limit:** chat's account-exhaustion breaker (Redis) is only readable from chat's admin route, so live reads
  connector-service's health snapshot (DOWN connectors) and remembers a provider's credit failure per decision. A
  provider whose breaker is open answers chat's `PROVIDER_CREDIT_EXHAUSTED` at once, costs nothing, and the next
  candidate is tried (it does use one of the two replacements).
- Reversal: stop producing `pickFault` (or remove the manager from the gateway service); the table can stay.
