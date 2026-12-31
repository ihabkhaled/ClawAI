# 37 — PAYG Credit Integrity

## Purpose

PAYG credit is the first mechanism in ClawAI that spends a customer's money
**before** the customer sees a result. Every other billing path charges for
something already delivered; this one holds real dollars, calls a provider, and
reconciles. That inverts the usual failure mode: a bug here does not produce a
wrong invoice, it produces an unbounded provider bill or a user refused at a
number their billing page never showed them.

Three properties have to hold no matter who touches the code next:

1. **A user can never spend past their balance** — by construction, not by
   reconciliation.
2. **Every dollar is attributable** — to a user, a surface, a request and a ledger
   row.
3. **The platform's margin inputs stay private** while the user's own allowance
   stays visible.

[ADR-078](../docs/13-adr/adr-078-payg-connector-credit.md) deliberately reversed a
documented decision to publish the cost ceiling. This rule is what keeps that
reversal narrow.

## Applies to

`apps/claw-auth-service/src/modules/credit/**` and `modules/quota/**`,
`apps/claw-connector-service` PAYG classification, `apps/claw-routing-service`
model-cost and metered router calls, `apps/claw-payment-service` credit top-up and
reversal, `packages/shared-entitlements` (`PaygMeter`), `packages/shared-constants`
(`payg-credit.constants.ts`), `packages/shared-types` (the PAYG enums and types),
and **every service that can reach a paid provider**: chat, image, workspace,
routing.

Deliberately NOT research: `claw-research-service` reaches search SaaS (Brave,
Exa, Tavily, ...), never a paid model, and is metered through
`FeatureUsageRecord`'s WEB_SEARCH / WEB_FETCH / WEB_EXTRACT allowances. It has
zero `PaygMeter` references and no `PaygSurface` member. The moment it calls a
paid model, rule 1 applies to it like anything else.

## Mandatory rules

1. **Every new money-spending surface reserves, finalizes and releases — and adds a
   `PaygSurface` member.** The three-call idiom is not optional and neither is the
   enum member. A surface with no member makes its spend **anonymous**, and "where
   did my $5 go" becomes unanswerable, which becomes a support ticket and then a
   chargeback. The enum and the caller change in the **same commit**.
   Runbook: [`skills/meter-a-paid-provider-call.md`](../skills/meter-a-paid-provider-call.md).

2. **The caller uses the granted ceiling, never the one it asked for.**
   `hold.maxOutputTokens` goes to the provider. Passing the requested value is what
   turns "overspend is impossible" back into "overspend is reconciled", and it
   typechecks either way, so it is a review target.

3. **Money is integer micro-USD. Floats are banned in every credit path.** No
   `parseFloat`, no `Math.round` (`Math.round(-0.5) === 0` while
   `Math.round(0.5) === 1`, so a credit and the charge offsetting it round
   asymmetrically), no `/` on a money value that is not integer division. Ratios are
   applied as `BigInt` arithmetic. Round **once**, at the final boundary.

4. **A balance is never logged next to a user id.** A log line pairing a `userId`
   with a wallet figure is a financial profile in a log store three services can
   read. Log the reservation id, the surface, and the outcome — never the balance
   with an identity attached. Redaction applies to `grantMicroUsd`,
   `purchasedMicroUsd`, `availableMicroUsd`, `heldMicroUsd` and every ledger amount.

5. **An unpriced model on a metered provider is blocked, never free.**
   `PAYG_MODEL_UNPRICED`, not a zero charge. An unpriced paid model is an unbounded
   liability, not a giveaway. This is why the model-cost seeder is launch-blocking.

6. **A PAYG provider may never resolve through the local zero-rate fallback.**
   `ModelCostService.unpricedSnapshot` answers a **local** provider with
   `isPriced: true` at a rate of **0** — correct for a user's own GPU, catastrophic
   for a metered provider, and it looks exactly like a healthy lookup in the logs.
   `isUsablePaygRate` rejects any rate carrying `isLocalComputeFallback`. Never
   remove that check, and never add a paid provider to `LOCAL_COST_PROVIDERS`.

7. **The ledger is append-only. A correction is a new compensating row.** Never
   `UPDATE` or `DELETE` a `credit_ledger_entries` row. The wallet is a materialized
   sum of the ledger and must always reconcile to it:
   `wallet.grant + wallet.purchased == SUM(deltas)`. The same rule
   [rule 28](28-billing-integrity-and-api-contracts.md) applies to prices, invoices
   and refunds.

8. **Error payloads never carry a cost ceiling, a margin, or a provider rate.** A
   402 carries `errorCode`, `availableMicroUsd` and `requiredMicroUsd` — the
   user's own numbers plus the code the frontend maps, beside the envelope every
   error carries. No rate, no ceiling, no margin. The
   user's own allowance is public; the platform's rate card is not. This is the
   narrowed survivor of the threat
   [`billing-threat-model.md`](../docs/03-architecture/billing-threat-model.md)
   records as "learn margins from an error".

9. **Classification is decided server-side in auth-service only.** Never in
   `shared-entitlements`, never in a calling service. A predicate compiled into six
   `node_modules` copies changes only on a six-container rebuild, which would make
   the per-connector admin toggle unenforceable
   ([ADR-082](../docs/13-adr/adr-082-payg-classification-grain.md)). `PaygMeter`
   stays a thin client: call auth, return the answer.

10. **Fail closed for metered providers, open for exempt ones.** An unreachable
    auth-service refuses a PAYG request and lets a local one through. An outage must
    not hand out unbounded provider spend, and must not take the product down
    either.

    The exempt list (`PAYG_EXEMPT_PROVIDERS`) is OLLAMA, LLAMACPP and LOCAL (the free
    speech container, [ADR-128](../docs/13-adr/adr-128-free-local-speech-container.md)).

11. **A release returns each bucket to its own side, and is idempotent.** GRANT back
    to GRANT, PURCHASED back to PURCHASED — returning perishable allowance as
    purchased credit mints permanent money out of an expiring one. A second release
    of the same reservation is a **no-op**, not a second refund: gate on the row
    count `markReleased` returns.

12. **Money arriving from outside auth-service is idempotent at the database.**
    `credit_ledger_entries.source_event_id` is `@unique`, so a redelivered
    `billing.credit.topup_succeeded` collides in Postgres rather than at an
    application check two consumers can race.

13. **A price never lives in a constant.** Plan allowances live in `plans`; package
    prices and ratios live in immutable `CreditPackageVersion` rows. The header of
    `packages/shared-constants/src/payg-credit.constants.ts` states it: _"The one
    number this file must never contain is a price."_

14. **An operator adjustment is attributed and bounded.** An `ADMIN_ADJUSTMENT` row
    without both an `actor_user_id` and an 8–500 character reason is refused — an
    unattributed credit is indistinguishable from a fabricated payment. Bounded by
    `PAYG_MAX_ADMIN_ADJUSTMENT_MICRO_USD`. **Never** write a `TOPUP` row for a
    goodwill grant: `TOPUP` asserts money arrived, and finance reads it that way.

15. **`requestId` must not collide under fan-out.** Reservation is idempotent on
    `(userId, requestId)`, which is a feature for a retried request and a silent
    under-charge for a fan-out that reuses one key. Compare keys per lane; routing
    keys `${traceId}:${entryId}:${attemptNumber}`, because a retry inside an entry is
    a second paid call. `oncePerRequestId` is only for an id that names one piece of
    stored work which is redone when its result was lost; a call a user can ask for
    again never sends it.

16. **A clamped answer is visible to the user.** A silently shortened reply is worse
    than a refusal — the user cannot tell a truncation from the model's judgement.
    `clamped: true` must reach a rendered surface, and the test must assert the
    string is **visible**, not merely mounted.

17. **A non-token surface finalizes on measured units, never on zero tokens.** An
    image, transcription or speech call reserves its **expected** `imageUnits` /
    `audioSeconds` / `ttsCharacters` / `videoSeconds` and finalizes on the **measured** ones, and its
    model row carries the matching per-unit rate (`imagePerUnitMicroUsd`,
    `audioPerUnitMicroUsd` = per second of input audio, `ttsPerCharacterMicroUsd`,
    `videoPerUnitMicroUsd` = per second of generated video, ADR-137).
    OpenAI's image API reports no usage, so a zero-token finalize settled every
    OpenAI image at $0 and released the whole hold. A model whose response
    reports neither usage nor a unit the row prices (OpenAI `gpt-4o-mini-tts`)
    is not called at all — the TTS candidate filter skips it rather than settle
    on a guess. **Settle after the deliverable is persisted:** a surface that
    stores its output (TTS audio, a generated file) keeps the hold open until the
    store succeeds, finalizes then on the units measured from the provider
    response, and releases on a failed store — never charge for output the user
    did not receive (references: chat-service `SpeechJobManager` — per TTS segment,
    image-service `ImageGenerationService.persistAsset`). Mechanism:
    [`docs/03-architecture/payg-credit.md` § Unit metering](../docs/03-architecture/payg-credit.md#unit-metering--surfaces-that-are-not-priced-by-tokens).
18. **A credit refusal ends a candidate walk; it is never a reason to try the next
    provider.** A loop over provider candidates (transcription's modality
    fall-through, any auto-fallback chain) must treat a 402, a clamped hold, an
    unreachable meter or an unpriced model as a terminal, recorded result — not
    as a provider failure. Falling through either gets refused again or, on a
    provider auth classifies differently, spends credit the user was just told
    they lack. Reference: file-service `TranscriptionMeterManager` returns
    `REFUSED` instead of throwing, so `TranscriptionManager` cannot mistake it.
19. **A provider-ACCOUNT credit refusal is not a user credit refusal.** When
    the operator's key at a provider is out of credit (OpenRouter 402 "can only
    afford N"), chat-service throws `PROVIDER_CREDIT_EXHAUSTED` with HTTP
    **503**, never 402 — a 402 ends the candidate walk (§18), and an empty
    provider key says nothing about the next provider. Its one reactive retry
    is a distinct paid call: its own hold under `<requestId>:provider-retry`
    (§15), never the first attempt's key. The provider's text never reaches the
    user ([ADR-124](../docs/13-adr/adr-124-provider-key-credit-preflight-and-one-retry.md)).
    The same holds for the output-limit and rate-limit retries, and an
    ACCOUNT-wide exhaustion (OpenAI insufficient_quota, Anthropic "credit
    balance is too low", Gemini "exceeded your current quota") opens a
    10-minute breaker: that provider is refused with no hold and no call
    ([ADR-125](../docs/13-adr/adr-125-provider-refusals-recover-at-the-chokepoint.md)).
20. **A user cancel releases the in-flight hold; it never finalizes it.** When
    the owner stops a paid job (pack §72 — read aloud, image generation, video
    transcription), a provider call already in flight is aborted locally where
    the HTTP client supports a signal, and its hold is RELEASED
    (`PaygReleaseReason` `CANCELLED`) even when the provider answers anyway —
    that result is discarded, never stored, never charged. Output already
    persisted and finalized before the cancel landed stays charged (the user
    has it). The cancel flag lives in a store every replica reads (Redis, or
    the owning row itself) and is checked before each paid step and right
    after each provider call, so a cancel on replica A stops a job on replica
    B. Read aloud is the exception: the provider bills a request it has, so it is
    left to finish, its audio is stored and its measured units are finalized; only
    a part with no audio is released. A cancel is never a reason to try the next candidate (item 18), and it
    never claims the provider stopped when the provider has no cancel API.
    References: chat-service `SpeechJobManager` / `SpeechSynthesisManager`,
    image-service `ImageExecutionManager`, file-service `VideoCancellationManager` +
    `TranscriptionMeterManager`
    ([ADR-120 addendum 3](../docs/13-adr/adr-120-clawai-owns-multimodal-orchestration.md#addendum-3--user-cancellation-pack-72-2026-09-25)).
    Chat's model calls are the exception for a Stop: a request the provider already had is finalized (prompt
    estimate plus the text produced), one that never left is released as `CANCELLED`, and a lane deadline with no text
    shown is released as `TIMEOUT` ([ADR-291](../docs/13-adr/adr-291-a-stopped-or-timed-out-call-bills-only-what-the-provider-had.md)).

21. **Credit unlocks `allowImageGeneration` media (pictures, sound, drawn video), never filmed video; nothing else.**
    A filmed clip needs a paid plan, with or without credit (image-service enforces it). `hasPaygCredit`
    (auth-service entitlements: metering on and `availableMicroUsd > 0`) makes
    `hasPlanFeature` true for the features in `CREDIT_UNLOCKABLE_FEATURES`, today only
    `allowImageGeneration`. Never add a second balance check at the gate: the PAYG
    reservation is the spend gate and refuses with 402. Unreadable wallet = `false`
    (fail closed). Adding a feature to the set is a product decision
    ([ADR-139](../docs/13-adr/adr-139-credit-unlocks-media-generation.md)).

22. **A free credit-connector request is a bounded, counted, give-back-able admission, never a
    free hold.** `Plan.creditConnectorFreeRequestsPerMonth` (`null` unlimited, `0` none; default
    `0`) lets `CreditReservationManager` admit a call the wallet cannot cover, and ONLY then
    (credit first, allowance as the fallback) **for an unlimited allowance; a FINITE allowance is counted FIRST for a user with no purchased credit, and also with the metering switch OFF** (amended 2026-10-02: a Free account must stop at exactly the plan's number, grant or no grant, switch or no switch; no wallet is charged with the switch off). The count is ONE total across all credit connectors per user per UTC month (counter provider key `'*'`). Four things are not optional: (a) only the
    allow-listed token-priced surfaces (`FREE_ALLOWANCE_ELIGIBLE_SURFACES`) with no per-unit
    quantity are eligible: image, video, transcription (including the billed media read `TRANSCRIPTION_READ`, ADR-216), TTS and Live Intelligence viewing (`LIVE_INTELLIGENCE`, ADR-221) never are, because one clip can cost
    $1.60; (b) the slot is taken by one atomic `INSERT .. ON CONFLICT .. WHERE used_count < limit`
    on `credit_free_allowance_usage`, never a read-then-write; (c) the output is clamped to
    `min($0.15, plan ceiling / allowance)` so a free request is not an unbounded liability; (d) a
    release gives the slot back once (gated on the `markReleased` row count), to the month the
    call was taken in. An allowance call holds nothing, finalizes without moving money, and
    leaves a zero-amount `FREE_ALLOWANCE` ledger row. A spent cap refuses with its own
    402 `PAYG_FREE_ALLOWANCE_EXHAUSTED` (upgrade or add credit); purchased credit bypasses it. The chat
    shows it as a card because the refusal arrives over SSE
    ([ADR-142](../docs/13-adr/adr-142-free-allowance-on-credit-connectors.md), amendment 2026-10-02).

23. **A settled cost is shown back to PAYG users only, and fails closed.** `POST
/internal/credit/finalize` returns `{ settled, billingMode, settledCostMicroUsd? }`
    and the cost key exists only when auth-service named the user `PAYG` (a non-trial
    `FREE_DEFAULT` assignment). `SUBSCRIPTION`, `UNKNOWN`, an unrecognised value, a
    malformed body, an absent body (old auth) and a non-integer all mean "no cost".
    The figure is the amount charged, never the priced cost, rate, ceiling or margin,
    and the only place it leaves chat-service is the `run.usage` event's `costMicros`.
    The decision stays in auth-service (item 9): never branch on a plan in a caller
    ([ADR-078 addendum](../docs/13-adr/adr-078-payg-connector-credit.md), F108).
    One more reader (owner decision 2026-11-30): Highlight Studio shows a user the TOTAL of
    their own ledger debits for their own job (`internal/credit/job-debits`, the rows
    `credit/me/ledger` already lists). A total of what left the wallet, never a call's priced
    cost; a platform-paid Free job shows nothing taken ([ADR-237](../docs/13-adr/adr-237-highlight-studio.md) point 11).
24. **A prompt-cache write is billed from its own rate row or as plain input, and the
    hold covers it.** `calculateCostMicroUsd` prices `cacheWriteInputTokens` at
    `cacheWritePerMillionMicroUsd` ONLY when that rate is present and positive; null,
    zero or non-finite means the tokens are ordinary input. Never bill a write at a
    guessed premium and never at zero. `applySettlement` charges `min(actual, held)`,
    so a call that asks a provider to cache MUST reserve with `cacheWritePromptTokens`
    or the premium is silently absorbed; a caller-supplied hold (compare) therefore
    never caches. The caching switch is a per-model catalog row, default OFF, never an
    env var ([ADR-153](../docs/13-adr/adr-153-anthropic-prompt-caching-with-cache-write-billing.md);
    tests: `credit-cache-write.spec.ts`, `cache-write-billing.spec.ts`).
25. **A fixed-price surface is priced by the caller's versioned policy, never by a rate.**
    A surface in auth's `FIXED_PRICE_SURFACES` (`LIVE_INTELLIGENCE`, `HIGHLIGHT_STUDIO` and `DEEP_RESEARCH`;
    never `HIGHLIGHT_MODELS`, which is token-priced) reserves
    and finalizes with `fixedCostMicroUsd` (integer, ≤ $100) and every token, call and
    unit count 0; it is accepted for no other surface (400 `CREDIT_FIXED_PRICE_NOT_ALLOWED`),
    required there (400 `CREDIT_FIXED_PRICE_REQUIRED`) and never mixed with counts (400
    `CREDIT_FIXED_PRICE_MIXED`). Reserve holds exactly that amount with no rate lookup and
    no connector-policy check (kill switch and admin bypass still apply), never on the free
    allowance; finalize settles `min(fixedCostMicroUsd, held)`. Fixed-price-ness is read from
    the surface on the RESERVATION ledger row (ADR-221; tests: `credit-fixed-price.spec.ts`,
    `payg-meter-fixed-price.spec.ts`, `live-paid-block.manager.spec.ts`). Because finalize
    settles up to the hold, a caller that delivers part of a unit holds the whole price and
    finalizes only what is due (Highlight Studio charges the viewed share of a 10-minute
    analysis block, ADR-237; `highlight-fixed-charge-replay.spec.ts`).
    **A job that outlives the 15-minute hold sweeper is charged at start, not held.** The credit
    sweeper reclaims any open hold after `PAYG_RESERVATION_TTL_MS` (15 minutes) and a Deep research
    job runs up to 24 hours, so `DEEP_RESEARCH` reserves and finalizes in the same call
    (`DeepResearchCreditService.charge`, never an open hold) and a job that delivers nothing gets the
    dollar back through the existing job-refund path, once per hold (ADR-307; tests:
    `deep-research-credit.service.spec.ts`, `deep-research-allowance.concurrency.spec.ts`). The price is the
    admin setting `auth.deepResearchOveragePriceMicroUsd`; the user is charged at most the price they were
    shown, and a price that rose since the quote asks again. One job is paid by exactly one of the plan's
    monthly count, the credit or nothing (administrator), never two. A RELEASED request id is decided afresh as a new attempt (new usage record, new credit request id), so a replay
    can never hand out a free job; a stale unfinished claim is given back on RELEASE.
    **A refund that keeps a part of several charges is one batch with one key.** Never spread a kept amount charge by
    charge under separate keys: two callers that read the charges in another order both land, and the user is paid
    twice. Store the kept amount when the job ends, pass it with a `batchKey` to `CreditJobRefundService`, and test it with
    parallel settlements on a real database (`deep-research-topup-refund.postgres.spec.ts`).
26. **A hold prices a prompt the way settlement will.** A model with a long-prompt tier bills the whole request at the
    tier above a prompt size. Price both sides through `@claw/shared-utilities` (`calculateCostMicroUsd`,
    `clampOutputTokensToBalance`, `estimateInputCostMicroUsd`), which holds at the tier from 80% of the size, and pass
    the whole rate row: dropping the `longContext*` fields bills a long prompt at the short-prompt price
    (`long-context-billing.spec.ts`, `credit-long-context.spec.ts`).
27. **A billed call is booked even when its answer is thrown away, and never to the user.** A provider bills every
    200: cut off, blocked, empty, reasoning only, refused, or arriving after a cancel. The adapter sends the usage
    out with the failure, the platform records it once at the moment it happens (not only in a commit that a retry
    or a lost lease can skip), and the user's hold is released. A service that is called by another service returns
    those costs on the success AND the error body. A refusal that repeats for the same input gets a permanent
    status and code, and no caller retries it (`transcription-unusable-cost.spec.ts`,
    `highlight-speech-cost.spec.ts`, ADR-221 addendum 2026-12-01).
28. **A platform-paid call counts every billed output token, once.** Billed output is the reported completion plus
    `unreportedOutputTokens` (Gemini states its hidden thinking only in `total_tokens`). Any hop between the provider
    and the ledger carries that number, and a reply that was all thinking is priced, never "unknown". Send Gemini
    calls the shared `geminiThinkingSetting` (`@claw/shared-utilities`), never a second table; probe a new model
    before it gets a setting. **The user pays for the thinking of an answer, on every provider, exactly once**
    ([ADR-357](../docs/13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)): only
    chat's `withHiddenThinkingBilled` adds it to the output, only on proof from the provider's own totals, and the hold
    covers it before the call. A failed or unanswered call and a platform helper stay ClawAI's cost
    (`hidden-thinking-usage.utility.spec.ts`, `hidden-thinking.chokepoint.spec.ts`, `gemini-thinking.utility.spec.ts`, `highlight-thinking-cost.spec.ts`, `live-model-thinking-cost.spec.ts`,
    `internal-generate-caller-settlement.spec.ts`, ADR-250 amendment 2026-12-01).
29. **A sent call with no outcome is accounted once too.** A caller never gives up before the service that talks to
    the provider: it states its patience, and that service ends the provider call inside it. Whoever can read the
    reply books it; a reply that is never written is booked by the service that made the call. A timeout, an abort or
    a connection lost after sending is a bounded estimate (the most the call could have cost) flagged `estimated`,
    counted in platform budgets and never charged to a user; an error status or a failed connect records nothing
    (`transcription-unusable-cost.spec.ts`, `transcribe-caller.utility.spec.ts`,
    `highlight-speech-unanswered.spec.ts`, `transcript.manager.spec.ts`).

30. **Bought credit counts in what a user may pick, and only through one answer.** auth adds unspent bought credit to
    the plan's monthly credit and sends the result as `hiddenModels` and `creditUnlockedModels`; no service reads a
    balance to decide access. An unreadable wallet counts as $0, unknown prices hide every model a plan's credit would
    decide, an administrator's force-off always wins, and administrators are never limited. `creditUnlockedModels` is
    every model open only because of bought credit: nothing the platform chooses (AUTO, a fallback, a reviewer, an agent
    route, a platform-paid pick) may use one
    ([ADR-350](../docs/13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md), amendment).

## Prohibited patterns

- Calling a paid provider with `maxTokens` set to anything but `hold.maxOutputTokens`.
- Adding a metered surface without a `PaygSurface` member, or reusing a member that
  does not describe the spend.
- `parseFloat`, `Math.round`, or non-integer arithmetic anywhere on a money value.
- `logger.log(\`user=${userId} balance=${wallet.availableMicroUsd}\`)` — or any
  variant that pairs an identity with a balance.
- Charging zero for an unpriced model on a metered provider.
- Adding a paid provider to `LOCAL_COST_PROVIDERS`, or bypassing
  `isUsablePaygRate`'s `isLocalComputeFallback` check.
- `UPDATE`/`DELETE` on `credit_ledger_entries`, or "fixing" a wallet by writing the
  balance directly.
- Returning a provider rate, a margin, or `monthlyProviderCostCeilingMicroUsd`
  (the internal fair-use ceiling) in any error body or non-admin response. The
  user's own allowance and `paygCreditPercentBps` ARE public — a customer is
  entitled to know what share of their payment becomes credit.
- Storing a plan's credit allowance as an absolute figure. It is derived:
  `monthlyPrice x paygCreditPercentBps / 10000`. A stored amount is a second
  number tracking the price, and the two drift the first time somebody reprices.
- Implementing `isPayg` in `shared-entitlements` or in a calling service.
- Failing **open** on a metered provider when auth is unreachable.
- A release that credits the wrong bucket, or that is not gated on the update count.
- Writing a `TOPUP` ledger row for anything other than money that actually arrived.
- A price, ratio or allowance as a constant, an env var, or a client-supplied value.
- One `requestId` shared across the lanes of a fan-out.
- Finalizing an image, transcription or speech call with zero tokens and no unit
  count, or pricing one with a fake per-token rate ("$/image ÷ 8192").
- Finalizing (or storing) the result of a call the owner cancelled while it was
  in flight, or falling through to the next candidate after a cancel.
- Letting a non-admin read a rate card. `GET router-models/costs`, `GET router-models/costs/:provider/:model`, `POST router-models/costs/estimate` and `POST router-models/costs/price` are `@Roles(ADMIN)` + `ADMIN_MODELS_MANAGE` (closed 2026-11-02, ADR-198 amendment); a user surface gets the cost band only.
- Admitting a per-unit surface (image, video, transcription, speech) on the free
  allowance, or taking an allowance slot with a read-then-write instead of the
  single guarded upsert.
- Spending the free allowance before the user's credit, or leaving an allowance
  slot taken after the call was released.

## Correct pattern

The three-line idiom every metered surface uses:

```ts
const hold = await this.payg.reserve({
  userId,
  requestId, // unique per PAID CALL, not per user request
  provider,
  model,
  surface: PaygSurface.CHAT,
  promptTokens,
  cachedPromptTokens,
  requestedMaxOutputTokens,
});

try {
  // ALWAYS hold.maxOutputTokens — never the value you asked for.
  const out = await this.callProvider({ ...args, maxTokens: hold.maxOutputTokens });
  await this.payg.finalize(hold, extractUsage(out), { toolCalls });
  return out;
} catch (error) {
  await this.payg.release(hold, 'PROVIDER_ERROR'); // PaygReleaseReason: PROVIDER_ERROR | CANCELLED | TIMEOUT
  throw error;
}
```

`reserve` throws `PaygCreditExhaustedError` on a 402, carrying `errorCode`,
`availableMicroUsd` and `requiredMicroUsd`, so the caller maps it to a
`BusinessException` with `HttpStatus.PAYMENT_REQUIRED` — and nothing else.

## Enforcement

Each mechanism below **exists today**. Where a rule is review-only, it says so
rather than claiming a check that is not there.

| Rule                                   | Mechanism                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — surface enum member                | **Unit test** — `tools/__tests__/payg-surface-exhaustiveness.test.mjs` reads the real call sites and fails on a member no service emits, or one with no user-facing ledger label. It lives in `tools/` so `npm run knowledge:test` runs it on EVERY commit and push: `tools/affected` fans a package change out to its dependents and never the reverse, so a guard beside the enum would not run when an app deletes its last call site — exactly the change it exists to catch. `payg-credit-surfaces.spec.ts` covers the per-surface behaviour.                                                                                                              |
| 2 — granted ceiling used               | **Unit test** per surface asserting the provider mock received `hold.maxOutputTokens`, plus **review checklist**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3 — integer money                      | **Oxlint** `no-restricted-syntax` bans `Math.round` and `parseFloat` in payment-service logic files. **Extending the same block to auth-service's credit module is an open follow-up** — until then, auth is **review checklist** + `BigInt` column types.                                                                                                                                                                                                                                                                                                                                                                                                      |
| 4 — no balance beside a user id        | **Review checklist**, backed by [rule 19](19-logging-observability-and-redaction.md)'s redaction list. No automated check exists; a log-string scanner is the obvious future one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 5 — unpriced is blocked                | **Unit test** — a metered provider with no price row yields `PAYG_MODEL_UNPRICED` and no hold.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 6 — no local zero-rate fallback        | **Unit test** — `payg-classification.utility.spec.ts` asserts `isLocalComputeFallback` is treated as unpriced. Also asserted in `model-cost-seed.spec.ts` (no seeded model is in `LOCAL_COST_PROVIDERS`).                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 7 — append-only ledger                 | **Unit test** — asserts `(grant + purchased) - reserved = SUM(ledger)` after a concurrency run. NOT `wallet = SUM(ledger)`: a RESERVATION row is negative while the money is still in the buckets, so the gross comparison reports a false drift equal to the outstanding holds. **Repository review**: no `update`/`delete` on the ledger model.                                                                                                                                                                                                                                                                                                               |
| 8 — no margin in errors                | **Unit test** on the 402 body shape. **Review checklist** for new error payloads.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 9 — classification in auth only        | **Architecture test** — `packages/shared-entitlements/src/__tests__/payg-meter-boundary.spec.ts` scans the package source and fails on `PAYG_DEFAULT_PROVIDERS`, any rate type or cost function, or any per-million/threshold constant. **Review checklist** for calling services.                                                                                                                                                                                                                                                                                                                                                                              |
| 10 — fail closed / open                | **Unit test** — auth unreachable refuses a metered reserve and returns `metered: false` for an exempt one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 11 — bucket-correct idempotent release | **Unit test** — `credit-reservation.manager.spec.ts` covers per-bucket release and a double release as a no-op.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 12 — external money idempotent         | **Database** — `source_event_id` unique constraint. **Unit test** on replay.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 13 — no price in a constant            | **Review checklist**, plus the header comment in `payg-credit.constants.ts`. Seeder tests assert prices come from rows.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 14 — attributed adjustments            | **Unit test** — an adjustment without actor or reason is refused; one above the cap is refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 15 — non-colliding `requestId`         | **Unit test** per fan-out surface asserting N distinct holds for N lanes/attempts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 16 — clamp is visible                  | **Unit test** asserting the clamp string is **rendered and visible**, not merely mounted (frontend).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 20 — cancel releases, never finalizes  | **Unit tests** — chat `message-speech.service.spec.ts` "MessageSpeechService.cancel" (a late answer is stored and charged once; no audio → RELEASE `CANCELLED`; watcher stop across replicas), image-service cancel specs (mid-flight → hold released, asset not stored, no successor), file-service video cancellation specs (transcription hold released, no next provider).                                                                                                                                                                                                                                                                                  |
| 17 — units, not zero tokens            | **Unit tests** — `credit-unit-metering.spec.ts` (auth: RESERVATION then non-zero CONSUMPTION for an OpenAI image), `unit-metering.spec.ts` (shared-utilities: BigInt sums), `image-execution.manager.payg.spec.ts` (image: `imageUnits` on reserve and finalize), `model-cost-seed.spec.ts` (routing: per-image seed prices). **Review checklist** for new per-unit surfaces.                                                                                                                                                                                                                                                                                   |
| 22 — free allowance is bounded         | **Unit tests** — `credit-reservation.manager.spec.ts` "the free allowance fallback" (credit first, 402 when spent, give-back once, finalize moves no money), `credit-free-allowance.service.spec.ts` (null/0 semantics, one total key and per-month keys, N = 5 and N = 15, per-unit exclusion, ceiling clamp), `credit-reservation.manager.spec.ts` "the capped free allowance" (grant-funded counted, purchased bypass, kill switch off), `credit-free-allowance.utility.spec.ts`, `credit-free-allowance.repository.spec.ts` (guarded single-statement upsert, N of a parallel burst). **Live**: 16 parallel upserts on Postgres admitted exactly the limit. |

Rule 30 is enforced by the **unit tests** `plan-affordability.service.spec.ts`, `plan-affordability.utility.spec.ts`,
`entitlements.service.spec.ts` (auth), `hidden-models.spec.ts` (shared-entitlements) and
`plan-model-gate.denied.spec.ts` (routing).

Rule 27 is enforced for speech-to-text by `transcription-unusable-cost.spec.ts` (file-service) and
`highlight-speech-cost.spec.ts`, `transcript.manager.spec.ts` (live-service); for any other surface it is
**review checklist**.

Plus the standing gates: **CI job** (lint → typecheck → test → build per touched
workspace) and **knowledge check** (`npm run knowledge:coverage`, which fails if
this rule is unreachable from an index).

## Related skills

- [meter-a-paid-provider-call](../skills/meter-a-paid-provider-call.md)
- [deploy-payg-credit](../skills/deploy-payg-credit.md)
- [reconcile-billing-state](../skills/reconcile-billing-state.md)
- [add-a-payment-gateway-flow](../skills/add-a-payment-gateway-flow.md)

## Related context

- [PAYG credit architecture](../docs/03-architecture/payg-credit.md)
- [PAYG credit product spec](../docs/02-business-product/payg-credit-spec.md)
- [Business layer](../docs/business/README.md)
- [PAYG credit runbook](../docs/11-runbooks/runbook-payg-credit.md)
- [ADR-078](../docs/13-adr/adr-078-payg-connector-credit.md) · [079](../docs/13-adr/adr-079-auth-model-price-cache.md) · [080](../docs/13-adr/adr-080-one-reservation-not-two.md) · [081](../docs/13-adr/adr-081-retire-routing-cost-budget.md) · [082](../docs/13-adr/adr-082-payg-classification-grain.md) · [083](../docs/13-adr/adr-083-credit-topup-checkout-purpose.md)
- [rule 28 — billing integrity](28-billing-integrity-and-api-contracts.md)
- [event flow map](../context/event-flow-map.md) · [permission map](../context/permission-map.md) · [database ownership map](../context/database-ownership-map.md)

## Definition of done

- [ ] Every new paid-provider call site reserves, finalizes and releases, and uses
      `hold.maxOutputTokens`.
- [ ] A `PaygSurface` member exists for it, in the same commit, with a test.
- [ ] All money is integer micro-USD; no float, no `Math.round`, no `parseFloat`.
- [ ] No log line pairs a user id with a balance; no error body carries a rate,
      ceiling or margin.
- [ ] Unpriced and local-fallback cases are proven blocked, not free.
- [ ] Ledger movements are append-only and the wallet reconciles to their sum.
- [ ] Release is bucket-correct and idempotent; `requestId` is unique per paid call.
- [ ] A clamped answer is proven visible to the user.
- [ ] A non-token surface reserves expected units and finalizes measured units
      against a per-unit rate row.
- [ ] A user-cancellable paid job releases (never finalizes) the hold of a call
      that was in flight when the owner cancelled, and discards its result.
- [ ] The ADRs, the runbook and `docs/business/` are current with any change to the
      numbers or the policy.
