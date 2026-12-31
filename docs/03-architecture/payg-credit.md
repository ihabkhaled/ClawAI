# Pay-As-You-Go Connector Credit — the mechanism

How a paid provider call becomes a debit, end to end. The **decisions** behind
this design are in [ADR-078](../13-adr/adr-078-payg-connector-credit.md) through
[ADR-083](../13-adr/adr-083-credit-topup-checkout-purpose.md); the **intent and
acceptance criteria** are in
[`docs/02-business-product/payg-credit-spec.md`](../02-business-product/payg-credit-spec.md);
the **numbers** are in [`docs/business/`](../business/README.md). This page is the
machinery.

## The one-sentence version

A user's monthly plan allowance and their purchased credit live in one wallet in
auth-service; before any paid provider call, the calling service asks auth to
reserve money and is told the maximum number of output tokens it may request; the
provider is then physically incapable of producing an answer that costs more than
the balance.

## Vocabulary

| Term          | Meaning                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------- |
| **micro-USD** | Integer millionths of a dollar. Every money figure in this feature. Floats are banned.       |
| **GRANT**     | The plan allowance. Resets each period, does **not** roll over.                              |
| **PURCHASED** | Credit bought with money. Never expires, survives a downgrade.                               |
| **available** | `grant + purchased − reserved`, floored at 0. What the next request may spend.               |
| **hold**      | A reservation. Money removed from `available` but not yet spent.                             |
| **clamp**     | Lowering `maxOutputTokens` so the worst-case cost fits the balance.                          |
| **surface**   | Which product feature spent the money — a `PaygSurface` member, on every ledger row.         |
| **metered**   | This request will debit credit. The opposite is not "free to the user" but "free to ClawAI". |

`1 weighted token === 1 micro-USD` (`WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD`,
`packages/shared-constants/src/billing.constants.ts:13-14`). That identity is why
`Plan.monthlyProviderCostCeilingMicroUsd` and `Plan.monthlyTokenQuota` are the
same number, and why the credit grant is that same number rather than a third one.

## The six steps

### 1. Classification — is this request metered?

Decided **server-side, in auth-service, once**
([ADR-082](../13-adr/adr-082-payg-classification-grain.md)):

```
isPayg(provider, model) =
      provider ∉ PAYG_EXEMPT_PROVIDERS          -- { OLLAMA, LLAMACPP }
  AND connectorPolicy(provider) is PAYG         -- connector-service, cached 60 s
```

`connectorPolicy` is a rollup of `Connector.isPayAsYouGo` at **provider** grain:
a provider is PAYG when **any enabled** connector for it is PAYG.
`GET /internal/connectors/payg-policy` returns the map; auth caches it under
`claw:payg:policy:` for `PAYG_POLICY_CACHE_TTL_SECONDS` (60 s). There is
deliberately no `connector.payg_policy_changed` event.

`PaygMeter` in `packages/shared-entitlements` is a **thin client**. It calls auth
and returns the answer — no classification, no pricing, no thresholds — because a
predicate compiled into six `node_modules` copies would need six container
rebuilds to change, and D1 promises an admin toggle.

Three short-circuits return `metered: false` before any wallet read: `NOT_PAYG`,
`METERING_DISABLED` (the `payg.credit.enabled` kill switch), and `ADMIN_BYPASS`.

### 2. Rate lookup — what does this model cost?

auth reads the input and output rates from **routing-service**, which owns model
prices, over signed internal HTTP, cached 300 s under `claw:payg:rate:`
([ADR-079](../13-adr/adr-079-auth-model-price-cache.md)). The
`routing.model_cost.published` consumer busts one key when an administrator
reprices, so the change lands on the next request.

**The one assertion that carries this whole feature**:
`ModelCostService.unpricedSnapshot` answers a **local** provider with
`isPriced: true` at a rate of **0** — correct for a model on the user's own GPU,
catastrophic for a metered one. `isUsablePaygRate`
(`modules/credit/utilities/payg-classification.utility.ts`) therefore treats a
rate carrying `isLocalComputeFallback` as **unpriced and blocked**, never free.

An unpriced model on a metered provider is refused with `PAYG_MODEL_UNPRICED`. An
unreachable routing-service is refused with `PAYG_PRICING_UNAVAILABLE`. **Never
free** — an unpriced paid model is an unbounded liability, not a giveaway.

### 3. Affordability clamp — how long an answer can this balance buy?

```
inputCost        = ceil(promptTokens × inputRatePerToken)
                 + ceil(cachedPromptTokens × cachedRatePerToken)
affordableOutput = floor((available − inputCost) / outputRatePerToken)
maxOutputTokens  = min(requestedMax, affordableOutput)

if (inputCost > available)                        → 402 PAYG_PROMPT_TOO_EXPENSIVE
if (maxOutputTokens < PAYG_MIN_VIABLE_OUTPUT_TOKENS = 256) → 402 PAYG_CREDIT_EXHAUSTED
```

This is the design's keystone. A default hosted request asks for 16,384 output
tokens (`computeDefaultMaxTokensForProvider`), however long the prompt is; at $10
per million that single un-clamped worst case is around $0.16. Reserving the
un-clamped worst case would refuse many requests on small balances.

With the clamp, the caller sends `hold.maxOutputTokens` to the provider and the
provider **cannot** produce a response that costs more than the balance. The user
gets a shorter answer rather than a refusal, and the clamp is surfaced — it is not
a silent truncation (see §"Telling the user", below).

### 4. Reserve — the nine-window atomic admission

`CreditReservationManager` calls `RESERVE_QUOTA_LUA`
(`modules/quota/constants/quota-redis.constants.ts:94`) — one Redis `EVAL`,
**nine** windows, fail-closed ([ADR-080](../13-adr/adr-080-one-reservation-not-two.md)):

```lua
local names = {
  'DAY', 'WEEK', 'MONTH', 'PROVIDER_COST', 'CONCURRENCY', 'CHATS', 'MESSAGES',
  'CREDIT_GRANT', 'CREDIT_PURCHASED'
}
```

The two credit windows **invert the encoding** of the other seven: the "limit" is
the wallet bucket's balance read from Postgres, and the counter holds only the
**outstanding holds**. Settled spend is subtracted in Postgres and never
accumulated in Redis, so losing the Redis tail costs a safety margin, not a
balance — production Redis is RDB-only.

The debit order is **GRANT then PURCHASED**: spend the perishable half before the
money someone paid for.

A row is written to `WeightedUsageRecord` (`state: RESERVED`, `isPayg: true`, with
the per-bucket split) and a `RESERVATION` row to `credit_ledger_entries` carrying a
**negative** `amountMicroUsd` and **zero** bucket deltas. The reservation is
**idempotent on `(userId, requestId)`** — a retried request reuses its hold.

A caller whose `requestId` names one piece of stored work also sends
`oncePerRequestId: true`. Once that id has been charged (a settled hold, or one the
sweeper released and a late settle charged), a repeat answers
`{metered: false, reason: 'ALREADY_CHARGED'}`: the work is redone, the user is not
charged again. A hold released uncharged does not count. Only attachment
transcription sends it today (`transcription:<fileId>:…`), for a job that runs again
because the transcript was not saved. Never send it for work a user can ask for again.

### 5. Provider call, then finalize or release

The caller uses `hold.maxOutputTokens`, always — never the value it asked for.

- **Success** → `finalize` with the real usage (`promptTokens`,
  `completionTokens`, `cachedPromptTokens`, `reasoningTokens`, tool/search calls).
  The hold is reconciled against reality: a `CONSUMPTION` row moves the buckets, a
  `RESERVATION_RELEASE` row cancels the hold, and the pair sums to the actual
  spend. An unknown `reservationId` returns `204` and a warning, never a 5xx — the
  user already has their answer, and a finalize failure must not surface as a
  request failure.
- **Failure before the user got anything** → `release`. Idempotent: a double
  release is a no-op, not a double refund (`markReleased` returns the row count and
  the caller gates on it). Each bucket is returned **to its own side** — returning
  GRANT as PURCHASED would mint permanent money out of an expiring allowance.
- **Neither** (a crashed container, a killed replica) → the **sweeper** reclaims
  the hold after `PAYG_RESERVATION_TTL_MS` (15 min), single-flight under the Redis
  lock `claw:job:credit:reservation-sweep` with an owner-token compare-and-delete
  release. chat-service runs four replicas and a rolling recreate kills in-flight
  streams, so this path runs on every deploy — it is not theoretical.

### 6. The ledger is the record

`credit_ledger_entries` is **append-only**. The wallet row is a materialized sum
of it, and must always reconcile:

```
wallet.grantMicroUsd     == SUM(grant_delta_micro_usd)
wallet.purchasedMicroUsd == SUM(purchased_delta_micro_usd)
available                == SUM(amount_micro_usd)
```

Eleven `CreditLedgerKind` members explain every row: `PLAN_GRANT`, `GRANT_EXPIRY`,
`TOPUP`, `TOPUP_REVERSAL`, `RESERVATION`, `RESERVATION_RELEASE`, `CONSUMPTION`,
`ADMIN_ADJUSTMENT`, `PROVIDER_FAILURE_REFUND`, plus `FREE_ALLOWANCE` (ADR-142) and `BUDGET_REFUND` (the unused part of a bought Deep research budget, ADR-311; its own kind so the history does not say "provider failure"). **A correction is a new
compensating row, never an edit** — the same rule
[ADR-064](../13-adr/adr-064-refund-ledger-and-entitlement-policy.md) applies to the
payment service's financial tables.

`source_event_id` is `@unique`, so a redelivered `billing.credit.topup_succeeded`
collides **at the database** rather than at an application check two consumers can
race.

## The sequence

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant S as Calling service<br/>(chat / image / workspace / routing)
    participant M as PaygMeter<br/>(shared-entitlements)
    participant A as auth-service<br/>credit module
    participant C as connector-service
    participant R as routing-service
    participant DB as Postgres<br/>wallet + ledger
    participant RD as Redis<br/>hold counters
    participant P as Paid provider

    U->>S: send a message / generate an image
    S->>M: reserve({ userId, requestId, provider, model,<br/>surface, promptTokens, requestedMaxOutputTokens })
    M->>A: POST /internal/credit/reserve (inter-service auth)

    A->>A: kill switch? admin? exempt provider?
    A->>C: GET /internal/connectors/payg-policy (cached 60 s)
    C-->>A: { OPENAI: true, GEMINI: true, ... }

    alt not metered
        A-->>M: { metered: false, reason, maxOutputTokens }
        Note over S,P: local / disabled / admin — no wallet touched
    else metered
        A->>R: GET /internal/router-models/cost/:provider/:model (cached 300 s)
        R-->>A: { inputPerMillionMicroUsd, outputPerMillionMicroUsd, isPriced }
        A->>A: reject if unpriced or local-compute fallback
        A->>DB: read wallet (grant, purchased, reserved)
        A->>A: clamp maxOutputTokens to what `available` buys
        A->>RD: EVAL RESERVE_QUOTA_LUA — 9 windows, atomic
        Note over A,RD: refused on CREDIT_GRANT: read the hold counters<br/>and split again, at most CREDIT_HOLD_SPLIT_TRIES times
        alt refused
            RD-->>A: { ok: false, window: CREDIT_GRANT | ... }
            A-->>M: 402 PAYG_CREDIT_EXHAUSTED { available, required }
            M-->>S: throw PaygCreditExhaustedError
            S-->>U: 402 + "add credit" / degrade to a local model
        else admitted
            RD-->>A: { ok: true }
            A->>DB: WeightedUsageRecord(RESERVED) + ledger RESERVATION row
            A-->>M: { metered: true, reservationId, maxOutputTokens, clamped, heldMicroUsd }
        end
    end

    M-->>S: hold
    S->>P: call with maxTokens = hold.maxOutputTokens
    alt provider answered
        P-->>S: text + usage
        S->>M: finalize(hold, usage, { toolCalls })
        M->>A: POST /internal/credit/finalize
        A->>RD: decrement hold counters
        A->>DB: CONSUMPTION + RESERVATION_RELEASE rows; wallet updated
        A-->>M: 204
        S-->>U: answer (+ "shortened to fit your credit" if clamped)
    else provider threw
        S->>M: release(hold, 'PROVIDER_ERROR')
        M->>A: POST /internal/credit/release
        A->>RD: decrement hold counters
        A->>DB: RESERVATION_RELEASE — each bucket back to its own side
        A-->>M: 204 (idempotent)
    end

    Note over A,DB: neither arrived? the sweeper reclaims after 15 min,<br/>single-flight under claw:job:credit:reservation-sweep
```

## Every surface that meters

One `PaygSurface` member per place that can reach a paid provider. **Adding a
surface without adding a member is what lets spend become anonymous again**, which
is why [rule 37](../../rules/37-payg-credit-integrity.md) requires the two to
change together.

| `PaygSurface`        | Service   | What it covers                                                                                                                                        | Audit ids   |
| -------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `CHAT`               | chat      | Ordinary chat, regenerate, edit-resend, streaming                                                                                                     | U1          |
| `COMPARE`            | chat      | Compare mode — **one hold per lane**, not one per run                                                                                                 | —           |
| `JUDGE`              | chat      | The judge / critic second pass over a compare run                                                                                                     | —           |
| `ORCHESTRATION`      | chat      | The nine advanced labs; `workflow` narrows which one                                                                                                  | —           |
| `CODING_AGENT`       | chat      | The runtime-v2 agent loop — one row per turn                                                                                                          | U11         |
| `IMAGE`              | image     | Image generation, **including each attempt of an auto-fallback chain**                                                                                | U3, U4      |
| `FILE_GENERATION`    | chat      | Document/file content generation                                                                                                                      | —           |
| `WORKSPACE_ACTION`   | workspace | AI actions, multi-model review, chain NL draft, IMPL handoff                                                                                          | U8–U10, U12 |
| `ROUTING`            | routing   | The cloud router's own paid calls — **one hold per attempt**                                                                                          | U5, U6      |
| `TRANSCRIPTION`      | file      | Speech-to-text of an uploaded audio file / voice note — **one hold per provider attempt**, charged to the uploader                                    | —           |
| `TRANSCRIPTION_READ` | file      | Stateless `POST /files/transcribe-text` (audio or the audio track of a video, ADR-216) — charged to the caller; not counted against the token windows | —           |
| `VISION_HELPER`      | chat      | Helper vision for a lane that cannot see — **one hold per image per turn** (lanes + judge share it)                                                   | —           |
| `TTS`                | chat      | "Read aloud" of an assistant reply — **one hold per provider attempt**; a replay of stored audio is free                                              | —           |
| `VIDEO`              | image     | Text/image-to-video generation — **one hold per provider attempt**, priced per SECOND of clip (ADR-137)                                               | —           |

There is **no `RESEARCH` member**: research-service reaches search SaaS, never a
paid model, and is metered through `FeatureUsageRecord` (see "Not metered", below).
An earlier revision of this table listed one that never existed in
`packages/shared-types/src/enums/payg-surface.enum.ts`.

The vision-prompt path (audit **U2**) previously hard-coded a direct Gemini call
and bypassed the chokepoint; it now goes through `callProvider` at
`PaygSurface.IMAGE` with `workflow` naming the vision step.

`requestId` must not collide under fan-out. Compare keys per lane; routing keys
`${traceId}:${entryId}:${attemptNumber}` because a retry inside an entry is a
second paid call and sharing the key would silently under-charge it.
Transcription keys `transcription:${fileId}:${provider}`: stable across a
redelivered job, distinct per provider so a modality fall-through is its own hold.
The vision helper keys `${turnId}:vision:${fileId}` (`…:attempt:N` for a
fall-through): compare lanes and the judge of one turn reuse ONE description,
so one image is one paid call, not one per lane (ADR-120 batch 5). See
[`skills/meter-a-paid-provider-call.md`](../../skills/meter-a-paid-provider-call.md).

### Not metered, and why

| Path                                        | Why                                                                                                                                                              |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claw-agent-service`                        | Control plane only — grep for provider hosts returns zero hits                                                                                                   |
| `claw-research-service` search calls        | A search SaaS, metered separately from model inference                                                                                                           |
| `claw-file-generation-service` formatters   | Formatters, no model call of their own                                                                                                                           |
| `claw-memory-service` embeddings            | Local embeddings                                                                                                                                                 |
| Ollama / llama.cpp                          | `PAYG_EXEMPT_PROVIDERS` — the user's or operator's own hardware                                                                                                  |
| **Ollama Cloud**                            | **Unmetered by default.** A routing-only provider name connector-service does not carry, so it resolves unclassified. ADR-078 A3; the lever is the admin toggle. |
| **Admin routing replay / shadow eval (U7)** | **Known gap.** Reaches billed providers with no `userId`; `RoutingDecision` has no `userId` column. Recorded at `router-shadow-evaluation.manager.ts:138`.       |

## Unit metering — surfaces that are not priced by tokens

Some paid calls produce no token usage at all: OpenAI's `/images/generations`
answers with `created` and `data` and nothing else; a transcription is billed by
the length of the audio; speech synthesis by the length of the text. Settling
those on tokens settles them at **$0** — which is exactly how every OpenAI image
was free until 2026-09-25.

The PAYG wire therefore carries three **optional** unit counts beside the token
counts (`PaygUnitCounts` in `@claw/shared-types`):

| Field           | Priced by (`ModelCostVersion` column) | Unit                                      | DTO bound |
| --------------- | ------------------------------------- | ----------------------------------------- | --------- |
| `imageUnits`    | `imagePerUnitMicroUsd`                | one generated image                       | ≤ 10      |
| `audioSeconds`  | `audioPerUnitMicroUsd`                | one **second** of INPUT audio (STT)       | ≤ 7,200   |
| `ttsCharacters` | `ttsPerCharacterMicroUsd`             | one character of synthesised speech (TTS) | ≤ 100,000 |
| `videoSeconds`  | `videoPerUnitMicroUsd`                | one **second** of generated video         | ≤ 300     |

`audioPerUnitMicroUsd` is **per second of input audio** — not per minute and not
per audio token. whisper-1's $0.006/min is `100` micro-USD per second.

- **Reserve** takes the **expected** units. They join the prompt on the fixed
  side of the affordability clamp (`calculateUnitCostMicroUsd`), so the hold is
  the real price: one gpt-image-1 image holds exactly `167_000`.
- **Finalize** takes the **measured** units — images actually returned, seconds
  actually transcribed, characters actually synthesised. A call that produced
  nothing finalizes `0` units (or, more usually, is released).
- **Math.** `calculateCostMicroUsd` sums token modalities (each rounded up once,
  per-million rates) and per-unit products (exact integer products) in `BigInt`,
  and converts to `number` once, refusing anything past `MAX_SAFE_INTEGER`.
- **Compatibility.** Every field is optional and absent means zero. `PaygMeter`
  only puts a unit field on the wire when it is positive, so a token-only caller
  sends byte-for-byte what it sent before; auth-service defaults a missing field
  to `0`. Old callers are unchanged.
- **A per-unit row has zero token rates by design.** auth's local-fallback check
  (`ModelRateClient.looksLikeLocalFallback`) and routing's dearest-rate fallback
  (`findMostExpensiveForProvider`) both look at the per-unit columns, so a
  per-image row is neither refused as "free local" nor used to price an unknown
  chat model's output at $0. The routing fallback also skips media, live and
  transcription models that bill per token.

| Surface                            | Model rows priced by                 | Reserve units                                 | Finalize units                        |
| ---------------------------------- | ------------------------------------ | --------------------------------------------- | ------------------------------------- |
| `IMAGE` (OpenAI)                   | `imagePerUnitMicroUsd`               | `imageUnits: 1`                               | images returned                       |
| `IMAGE` (Gemini)                   | tokens (`usageMetadata`)             | `imageUnits: 1` (no per-image rate → adds 0)  | images returned + tokens              |
| `IMAGE` (xAI Grok Imagine)         | `imagePerUnitMicroUsd` ($0.02/$0.08) | `imageUnits: 1`                               | images returned                       |
| `TRANSCRIPTION` (OpenAI whisper-1) | `audioPerUnitMicroUsd` (100 µUSD/s)  | `audioSeconds`: ceil(bytes / 1,000), ≤ 7,200  | `verbose_json` `duration`, rounded up |
| `TRANSCRIPTION` (Gemini)           | tokens (`usageMetadata`)             | `promptTokens` 32/s + 128; output 8/s + 1,024 | reported tokens                       |
| `TTS` (OpenAI tts-1 / tts-1-hd)    | `ttsPerCharacterMicroUsd` (15 / 30)  | `ttsCharacters`: code points sent, ≤ 4,000    | characters sent                       |
| `TTS` (Gemini `…-tts`)             | tokens (`usageMetadata`)             | prompt = text + 16; output 4/char (≤ ceiling) | reported tokens                       |

Prices live only in `ModelCostVersion` rows (seeded list prices in
`model-cost-seed.constants.ts`, seed v4 for the OpenAI image rows, seed v5 for
whisper-1, seed v6 for tts-1 / tts-1-hd / gemini-2.5-flash-preview-tts, seed v18 for the 3.8 TTS
models and the December 2026 `gemini-2.5-pro` price, seed v19 for Gemini's separate AUDIO input rates
(`audioInputPerMillionMicroUsd`; audio tokens are held and settled apart from text), seed
v7 for the sized `gpt-image-1@<w>x<h>` rows, seed v8 for Grok Imagine:
`grok-imagine-image` $0.02, `grok-imagine-image-2.0` $0.08 — its top tier,
since image-service pins no xAI quality/resolution; an unknown Grok image model
is metered on the 2.0 row). Before v8 Grok images had no row, the provider
fallback priced them at `grok-4`'s TOKEN rate, and a zero-token finalize settled
them at $0. A row that fills a gap over such a cached fallback rate is flagged
`replacesFallbackRate`, so the seed publishes `routing.model_cost.published`
for it and auth drops the cached fallback answer.

**Settle after the deliverable is persisted.** The measured units are captured
from the provider response at once, but the hold is finalized only after the
deliverable is saved. TTS keeps its hold OPEN until the audio file is stored
and `metadata.speech` written; a store that fails or runs out of the request
deadline RELEASES the hold (wire reason `CANCELLED`, logged
`reason=STORE_FAILED`), so the user never pays for audio they did not receive
and the platform absorbs that provider cost. The 50 s TTS request budget keeps
`SPEECH_SETTLEMENT_RESERVE_MS` (the meter's 5 s timeout) free after the store
for that one call. image-service follows the same rule: the image hold settles
after the file is stored and the asset row written, and a failed persist
releases it (row `IMAGE_STORAGE_FAILED`).

A transcription credit refusal (402, clamped hold, meter down,
unpriced model) is a recorded RESULT on the file row — `INSUFFICIENT_CREDIT` or
`CREDIT_CHECK_UNAVAILABLE` — and never falls through to a second paid provider. Runbook for
a new per-unit surface:
[`skills/meter-a-paid-provider-call.md`](../../skills/meter-a-paid-provider-call.md#meter-a-per-unit-surface).

## Telling the user

A clamp that nobody sees is a silently truncated answer, which is worse than a
refusal. `clamped: true` propagates as `LlmResponse.paygClamped`, onto the
assistant message metadata, and as a `StreamEventType.PAYG_CREDIT_CLAMPED` frame.

Compare is **all-or-nothing**: every lane's hold is taken up front, and if one
does not fit, none is taken and `PAYG_COMPARE_CREDIT_INSUFFICIENT` is raised — a
partial fan-out charges for a comparison the user cannot use.

Refusal payloads carry `errorCode`, `availableMicroUsd` and `requiredMicroUsd` —
the user's own numbers plus the code the frontend maps — and **no rate, ceiling
or margin
else**. Never a cost ceiling, never a margin, never a provider rate.

## Top-up

`POST /billing/credit-topup/checkout-sessions` with
`{ packageId, gateway, idempotencyKey }` and **never an amount**.
`CreditChargeResolverService` derives the charge from an immutable
`CreditPackageVersion` fetched out of auth. On capture, payment writes an outbox
row and publishes `billing.credit.topup_succeeded`; auth's inbox consumer raises
`PURCHASED` exactly once, keyed on the unique `source_event_id`
([ADR-083](../13-adr/adr-083-credit-topup-checkout-purpose.md)).

**Boot ordering is load-bearing.** `packages/shared-rabbitmq/src/rabbitmq.service.ts:114`
publishes **without `mandatory`** onto a topic exchange, and queues are asserted by
the **consumer** at boot. If payment drains a credit event before auth has ever
subscribed, the message is discarded, no DLQ receives anything, and the outbox row
is still marked `PUBLISHED` — the money is taken and no credit is granted.
**auth-service must be healthy before payment-service starts.**

## Grant renewal

The GRANT bucket is **a share of what the user pays**:

```
monthlyGrant = activeMonthlyPrice.amountMinor x Plan.paygCreditPercentBps / 10000
```

Pay $20 on a 50% plan (every paid plan since ADR-209) and $10.00 of connector credit lands in the wallet. The
rate is the only stored configuration; the amount is always derived, so a
repricing carries the allowance with it and there is no second number to drift
(ADR-078, amended).

Read from the ACTIVE immutable `PlanPriceVersion`, always the MONTHLY one — a
longer-term subscriber pays a discounted total (20% off for a year by default), and a
discount on the subscription is not meant to be a discount on the allowance.

A plan with no active monthly price, or a price of zero, grants nothing. Thirty
percent of nothing is nothing; Free therefore carries no connector credit and
runs on local models. That is the model, not a missing case.

`CreditGrantService.roll` is called from the reservation path as well as the
scheduler, so a user whose period rolls a minute before their next message is
not told they have no credit until a background job happens to run. Unused grant
does NOT roll over; the sweep writes its own `GRANT_EXPIRY` row rather than
silently overwriting, so the balance still sums to the ledger across a period
boundary.

**`monthlyProviderCostCeilingMicroUsd` is not this number.** It is the fair-use
bound on total weighted spend across every provider including local compute, and
`buildCreditLimits` passes `null` for it on a metered request — the wallet is the
sole dollar bound, so a user who buys credit can spend it.

## Events

| Pattern                          | Producer | Consumer | Purpose                        |
| -------------------------------- | -------- | -------- | ------------------------------ |
| `billing.credit.topup_succeeded` | payment  | auth     | Raise `PURCHASED`, once        |
| `billing.credit.topup_reversed`  | payment  | auth     | Compensating `TOPUP_REVERSAL`  |
| `credit.balance.low`             | auth     | audit    | Threshold crossing, warn early |
| `credit.balance.exhausted`       | auth     | audit    | The wall was hit               |
| `credit.grant.renewed`           | auth     | audit    | A period rolled                |
| `routing.model_cost.published`   | routing  | auth     | Bust one cached rate           |

`routing.model_cost.published` carries `{ provider, modelKey, version }` and
**never a rate** — a topic exchange is readable by any consumer that binds the
pattern, and a rate is a margin input.

## Storage

| Table                     | Owner     | What it holds                                                          |
| ------------------------- | --------- | ---------------------------------------------------------------------- |
| `user_credit_wallets`     | auth      | One row per user: grant, purchased, reserved, period, lifetimes        |
| `credit_ledger_entries`   | auth      | Append-only movements; unique `source_event_id`                        |
| `credit_packages`         | auth      | Top-up SKUs (no money on the row)                                      |
| `credit_package_versions` | auth      | Immutable price + credit, `activeKey` partial-unique idiom             |
| `weighted_usage_records`  | auth      | + `is_payg`, `credit_grant_micro_usd`, `credit_purchased_micro_usd`    |
| `connectors`              | connector | + `is_pay_as_you_go`                                                   |
| `checkout_sessions`       | payment   | + `credit_package_id`, `credit_package_version_id`, `credit_micro_usd` |

## Failure modes, and which way each fails

| Failure                       | Metered request                                                                                 | Exempt request |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | -------------- |
| auth-service unreachable      | **refused** (closed)                                                                            | proceeds       |
| routing-service unreachable   | **refused** — `PAYG_PRICING_UNAVAILABLE`                                                        | proceeds       |
| connector-service unreachable | cached policy, then **refused**                                                                 | proceeds       |
| Redis unreachable             | **refused** — the admission gate is Redis                                                       | proceeds       |
| Model has no price row        | **refused** — `PAYG_MODEL_UNPRICED`, never free                                                 | n/a            |
| RabbitMQ down at top-up       | money taken, credit granted late from the outbox — **unless auth never subscribed** (see above) | n/a            |
| Request dies mid-flight       | hold reclaimed by the sweeper after 15 min                                                      | n/a            |

An outage must not hand out unbounded provider spend, and must not take the whole
product down either. Fail **closed** for metered, **open** for exempt — which is
D4 exactly.

## The HTTP surface

Frozen contract. Everything that spends money codes against this.

### Internal — auth-service, `/api/v1/internal/credit/*`

Every route requires `buildInterServiceAuthHeader` and validates with bounded
Zod. These move dollars, so they deliberately do NOT inherit the `@Public()`
shape that `internal/quota` still has.

| Route                                              | Body                                                                                                                                                                                              | Returns                                                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /internal/credit/reserve`                    | `userId`, `requestId`, `provider`, `model`, `surface`, `workflow?`, `promptTokens`, `cachedPromptTokens`, `requestedMaxOutputTokens`, `imageUnits?`, `audioSeconds?`, `ttsCharacters?` (expected) | `{metered:false, reason, maxOutputTokens}` · `{metered:true, reservationId, maxOutputTokens, clamped, heldMicroUsd, availableAfterMicroUsd}` · **402** `{errorCode, availableMicroUsd, requiredMicroUsd}` |
| `POST /internal/credit/finalize`                   | `reservationId`, `usage{promptTokens, completionTokens, cachedPromptTokens, reasoningTokens}`, `toolCalls`, `searchCalls`, `imageUnits?`, `audioSeconds?`, `ttsCharacters?` (measured)            | `200` `{ settled, billingMode, settledCostMicroUsd? }` (F108; cost for PAYG only, was `204`)                                                                                                              |
| `POST /internal/credit/release`                    | `reservationId`, `reason`                                                                                                                                                                         | `204`                                                                                                                                                                                                     |
| `GET /internal/credit/wallet/:userId`              | —                                                                                                                                                                                                 | `PaygWalletSnapshot`                                                                                                                                                                                      |
| `GET /internal/credit/packages`                    | —                                                                                                                                                                                                 | active `CreditPackageView[]`. payment-service proxies this so the checkout UI has a single origin.                                                                                                        |
| `GET /internal/credit/packages/:id/active-version` | —                                                                                                                                                                                                 | the immutable version a top-up is priced from. Deliberately uncached: it decides a charge.                                                                                                                |

`reserve` is idempotent on `(userId, requestId)` — a retry reuses its hold
rather than taking a second one. `finalize` on an unknown reservation returns
`204` and warns: the user already has their answer, and a bookkeeping failure
must never surface as a failed request.

### User-facing — nginx `location /api/v1/credit` → auth-service:4001

**Not under `/api/v1/billing`.** That prefix already proxies to
payment-service, so an auth-owned wallet route placed there resolves to the
wrong service in production while passing every localhost test.

| Route                                | Returns                                        |
| ------------------------------------ | ---------------------------------------------- |
| `GET /credit/me`                     | `PaygWalletSnapshot` (incl. `freeAllowance`)   |
| `GET /credit/me/ledger?cursor&limit` | `{entries: PaygLedgerEntryView[], nextCursor}` |
| `GET /credit/packages`               | `CreditPackageView[]` — active versions only   |

### Admin — `/api/v1/admin/credit`, already proxied to auth

All gated on `ADMIN_CREDIT_MANAGE`: `GET /wallets/:userId`,
`POST /wallets/:userId/adjust`, `GET|POST /packages`,
`POST /packages/:id/versions`.

The admin page for the wallet routes is `/admin/credit` (sidebar: Admin → User credit, `ADMIN_CREDIT_MANAGE`). An
administrator pastes a user id, types a signed dollar amount (a minus sign removes credit) and a reason of at least 8
characters; the page calls `POST /wallets/:userId/adjust` and then shows the wallet. A positive amount lands in the
**purchased** bucket, any role or plan. The change is a `CreditLedgerKind.ADMIN_ADJUSTMENT` row carrying the
administrator's id and the reason. Credit given by editing the database directly bypasses this path and its audit row.

### Top-up purchase — payment-service, inherits `location /api/v1/billing`

| Route                                             | Purpose                                                                                                                                                                 |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /billing/credit-topup/checkout-sessions`    | Start a purchase. Body is `{packageId, gateway, idempotencyKey}` and **never an amount** — the price is resolved server-side from the immutable `CreditPackageVersion`. |
| `GET /billing/credit-topup/packages`              | The buyable catalog, proxied from auth so the checkout UI has one origin.                                                                                               |
| `GET /billing/credit-topup/checkout-sessions/:id` | Poll a started purchase.                                                                                                                                                |

There is deliberately **no** completion route here: settlement reuses the
purpose-agnostic `/billing/checkout-sessions/:id/complete-*` endpoints, so a
top-up goes through `PaymentActivationService` like every other payment.

## Prompt-cache writes

Anthropic bills a prompt-cache WRITE at 1.25x input and a READ at 0.1x, and its
`input_tokens` excludes both. The prompt is therefore three disjoint slices: fresh
input, cache read (`cachedPromptTokens`), cache write (`cacheCreationPromptTokens`,
`RawTokenBreakdown.cacheWriteInputTokens`). The write slice is priced at
`cacheWritePerMillionMicroUsd` only when that row is positive, else as input
(`effectiveCacheWriteRate`). Because settlement is `min(actual, held)`, a request that asks
for caching reserves with `cacheWritePromptTokens` and the clamp holds those tokens at the
dearer of the two rates. The per-model switch is `connector_models.prompt_caching`
(default OFF). See [ADR-153](../13-adr/adr-153-anthropic-prompt-caching-with-cache-write-billing.md).

## Credit unlocks media generation

A Free-plan user with spendable credit may generate images and video, paid from that
credit ([ADR-139](../13-adr/adr-139-credit-unlocks-media-generation.md)). Auth-service
adds `hasPaygCredit` to the entitlements payload (metering on and available > 0, read
fresh on every call; the entitlements adapter has no cache, so a top-up applies on the
next request). `hasPlanFeature` returns true for `allowImageGeneration` when it is set.
The reservation still refuses with 402 when the balance cannot cover the hold. TTS and
the vision helper stay plan-gated.

## Free allowance on credit connectors

> Update 2026-10-07 ([ADR-162](../13-adr/adr-162-free-allowance-is-a-meter-and-skips-expensive-models.md)): the allowance is also a monthly money meter (`creditConnectorFreeBudgetMicroUsd`) and does not cover models whose output price is above `creditConnectorFreeMaxModelOutputMicroUsd`. A dearer model is refused with `PAYG_MODEL_NOT_IN_FREE_ALLOWANCE` and AUTO routing leaves it out. Shown to users as a percentage only.

A plan may give its users a few free requests on credit connectors per UTC month, **one total across all of them** (amended 2026-10-02)
([ADR-142](../13-adr/adr-142-free-allowance-on-credit-connectors.md)). The plan catalogue seeds Free with 10 (fresh installs only);
production gives Free **1** a month (public pricing page, checked 2026-12-24). Every paid plan has 0. The setting is `Plan.creditConnectorFreeRequestsPerMonth` (`null` unlimited, `0` none),
editable in the admin plan form.

```
reserve(call)
  classify -> metered credit connector (metering off: finite allowance still counted, nothing charged)
  finite allowance and no purchased credit -> CreditFreeAllowanceService.tryAdmit FIRST
  credit covers the hold?  -> ordinary wallet hold (unlimited allowance / purchased credit)
  otherwise                -> CreditFreeAllowanceService.tryAdmit
        surface eligible and no per-unit quantity?   no -> 402
        plan allowance > 0 or null?                  no -> 402
        clamp output to min($0.15, plan ceiling / allowance)   too small -> 402
        INSERT .. ON CONFLICT DO UPDATE .. WHERE used_count < limit   no row -> 402
        -> { metered: true, heldMicroUsd: 0, freeAllowance: true }
```

- **Cap-first and switch-independent (2026-10-02):** with a FINITE allowance and no purchased credit the
  request is counted before the wallet (a grant does not bypass it), and the count is enforced even with
  `payg.credit.enabled` off or missing (counted only, nothing priced or charged). Purchased credit bypasses
  the cap. Unlimited (`null`) allowances stay credit-first and, with the switch off, unmetered.
- **Counter:** `credit_free_allowance_usage`, unique `(user_id, provider, period_key)` with `provider` always
  the reserved total key `'*'` (one row per user per month), period the UTC `YYYY-MM`. The guarded upsert is the only writer that adds a slot, so
  parallel requests cannot exceed the limit; `release` subtracts one (floor 0).
- **Record:** a `WeightedUsageRecord` with `isPayg` and `isFreeAllowance`, zero bucket holds and the
  absorbed worst case as `estimatedCostMicroUsd`; `finalize` stores the real cost in
  `actualCostMicroUsd` and moves no wallet money. The sweeper reclaims an abandoned one through the
  same `release`.
- **Ledger:** a zero-amount `FREE_ALLOWANCE` row when used (`reason: FREE_ALLOWANCE_USED`) and a
  compensating row when given back (`FREE_ALLOWANCE_RETURNED:<reason>`).
- **Eligible surfaces:** CHAT, COMPARE, JUDGE, ORCHESTRATION, FILE_GENERATION, WORKSPACE_ACTION,
  ROUTING. Per-unit surfaces (IMAGE, VIDEO, TRANSCRIPTION, TRANSCRIPTION_READ, TTS) are never eligible: one clip can
  cost $1.60.
- **Refusal:** a spent cap is 402 `PAYG_FREE_ALLOWANCE_EXHAUSTED`. The chat shows a card ("You have used
  all N free requests ... Included models still work") with See plans and Add credit buttons.
- **Visible to the user:** `GET /credit/me` returns
  `freeAllowance: { limit, used, remaining, resetsAt }` (`limit` and `remaining` are `null` when
  unlimited; `null` for administrators or when the plan gives none; with metering off only a finite
  allowance is shown).

## Related

- [ADR-078](../13-adr/adr-078-payg-connector-credit.md) · [079](../13-adr/adr-079-auth-model-price-cache.md) · [080](../13-adr/adr-080-one-reservation-not-two.md) · [081](../13-adr/adr-081-retire-routing-cost-budget.md) · [082](../13-adr/adr-082-payg-classification-grain.md) · [083](../13-adr/adr-083-credit-topup-checkout-purpose.md)
- [`rules/37-payg-credit-integrity.md`](../../rules/37-payg-credit-integrity.md) — the constraints
- [`skills/meter-a-paid-provider-call.md`](../../skills/meter-a-paid-provider-call.md) — wiring a new surface
- [`docs/11-runbooks/runbook-payg-credit.md`](../11-runbooks/runbook-payg-credit.md) — deploying it
- [`docs/03-architecture/universal-token-accounting.md`](universal-token-accounting.md) — the chokepoint this rides on
- [`docs/03-architecture/billing-threat-model.md`](billing-threat-model.md)

## Cached audio tokens (2026-11-30)

Gemini reports the audio inside a cached prompt in `usageMetadata.cacheTokensDetails`, and `promptTokensDetails`
counts that audio again as part of the whole prompt. `finalize` therefore takes `usage.cachedAudioPromptTokens` and
prices cached audio as its own bucket (`cachedAudioInputPerMillionMicroUsd`, else the cached rate), apart from fresh
text, fresh audio and cached text. Without the count, cached audio is billed at the cache rate and the same number of
fresh TEXT tokens can be billed at the audio rate. Example (2.5 Flash-Lite, 1.1M prompt, 900k of 1M audio cached):
69,000 micro-USD before, 67,000 at Google's list rates now, 49,000 with no cached audio rate. Each caller has to
forward the count; a caller that omits it is billed as before. The reading that `promptTokensDetails` includes the
cached part follows from `promptTokenCount` including it (Google's API reference does not say so in words); it was
not confirmed with a live Gemini cache hit.

file-service transcription forwards both audio counts since 2026-11-30. Before that its Gemini adapter
dropped them, so a settlement on reported usage priced the audio at the text input rate.

## Long-prompt price tier (2026-11-30)

`ModelRateClient` keeps the four `longContext*` rate fields (defaulted to null, so an older routing-service or cache
entry still parses). Reserve and finalize price through the shared calculator, which holds at the tier from 80% of the
threshold and settles at the tier above it. Mechanism and residual risk:
[routing service guide](../04-backend/service-guide-routing.md#long-prompt-price-tier-2026-11-30). Pinned by
`credit-long-context.spec.ts`.
