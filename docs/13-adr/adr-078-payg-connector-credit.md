# ADR-078: PAYG connector credit is the promoted provider-cost ceiling, not a new column

> **AMENDED 2026-10-31 by [ADR-209](adr-209-monthly-connector-credit-is-fifty-percent-of-plan-price.md):** every paid plan now converts 50% of its price (5000 bps). The 30% / 25% rates in the tables below are the original derivation.

**Status**: Accepted — **amended 2026-08-29, see "Amendment: credit is a share of
the payment"**
**Date**: 2026-08-29
**Deciders**: ClawAI core team
**Slice**: Pay-as-you-go connector credit (PAYG flagship)

## Context

The product needs a visible dollar allowance: a user should see what their plan
gives them each month for paid cloud inference, watch it fall, buy more, and be
refused politely at zero while local models keep working.

The obvious implementation is a new `Plan.monthlyPaygCreditMicroUsd` column and a
new wallet enforced beside the existing quota system. **That is wrong, and the
reason is a single line of arithmetic.**

`packages/shared-constants/src/billing.constants.ts:13-14`:

```ts
export const MICRO_USD_PER_USD = 1_000_000;
export const WEIGHTED_TOKENS_PER_USD = 1_000_000;
```

`packages/shared-constants/src/billing.constants.spec.ts:26` guards the identity
deliberately — _"This identity is what lets `weightedTokens = ceil(costMicroUsd)`.
If the two ever diverge, every quota in the system silently rescales."_

So **one weighted token is exactly one micro-USD**, and the platform was already
selling a monthly dollar allowance under two names. Before this change,
`prisma/seeders/plan-catalog.json` for the Starter tier read:

```jsonc
"monthlyTokens": 750000,
"costCeilingMicroUsd": "750000",   // byte-identical
```

`monthlyTokenQuota` and `monthlyProviderCostCeilingMicroUsd` were the same number
in the same unit. `RESERVE_QUOTA_LUA` already enforced both, as windows 3 and 4
of its seven (`modules/quota/constants/quota-redis.constants.ts`).

Adding a third column would have created a **third name for one value, with the
smallest of the three binding first**. A Starter user would have read "$1.50
credit, $1.20 remaining" on their billing page and then been refused at $0.75 by
`PROVIDER_COST_BUDGET_EXCEEDED` — a different error code, from a different
subsystem, quoting a number the UI never showed them. That is the same class of
defect [rule 28](../../rules/28-billing-integrity-and-api-contracts.md) already
records live in production once: the Free plan advertising 300,000 tokens a day
against a 20,000 weekly ceiling.

Two further facts shaped the decision:

- `QuotaService.reserveWeighted` and `WeightedUsageRecord` existed and were
  production-grade, but had **zero call sites** outside their own spec. The
  reserve→finalize→release machinery this feature needs was already written and
  simply never wired.
- `monthlyProviderCostCeilingMicroUsd` was documented as permanently invisible.
  `docs/06-data/plan-and-quota-specification.md:64` says _"The cost ceiling is an
  internal profitability control and is never returned to a normal user."_
  `docs/03-architecture/billing-threat-model.md:108` lists _"Learn margins from an
  error → Cost ceilings are internal; error payloads carry stable codes only."_

## Decision

**`Plan.monthlyProviderCostCeilingMicroUsd` becomes the PAYG credit allowance.**
It is promoted from a hidden margin control to the user-visible number, and
backed by a two-bucket wallet (`UserCreditWallet`) so it can be topped up.

No third column. `monthlyTokenQuota` moves in lockstep with the ceiling — same
unit, same number, one source of truth — and the seeders keep them identical by
construction (`prisma/seeders/plan-payg-allowance.seeder.js` moves three quota
columns and the ceiling together, and refuses to let them drift).

### D1 — which providers are pay-as-you-go

All paid cloud providers: `OPENAI`, `ANTHROPIC`, `GEMINI`, `DEEPSEEK`, `GROK`,
`AWS_BEDROCK`. `OLLAMA` and `LLAMACPP` are free. The list in
`PAYG_DEFAULT_PROVIDERS` is only the **default the migration backfills**;
`Connector.isPayAsYouGo` is the runtime authority and is admin-editable
(see [ADR-082](adr-082-payg-classification-grain.md)).

### D2 — the plan allowance, raised on every tier

| plan      | price | ceiling before | ceiling after | % of revenue | delta  |
| --------- | ----: | -------------: | ------------: | -----------: | ------ |
| free      |    $0 |          $0.30 |     **$0.30** |            — | —      |
| starter   |    $5 |          $0.75 |     **$1.50** |          30% | +$0.75 |
| plus      |   $10 |          $1.75 |     **$3.00** |          30% | +$1.25 |
| pro       |   $20 |          $4.00 |     **$5.00** |          25% | +$1.00 |
| team      |   $50 |         $11.00 |    **$12.50** |          25% | +$1.50 |
| scale     |  $100 |         $24.00 |    **$25.00** |          25% | +$1.00 |
| unlimited |  $200 |         $50.00 |    **$50.00** |          25% | —      |

**No user loses spending power** — but four raw column values DO change, and
saying "every tier goes up" without naming them would have been false. The
distinction matters because the DAY/WEEK/MONTH windows are charged on every
request, not only metered ones, so a reduction there is a real entitlement
change until you show it is not binding.

| plan      | column              |     before |          after | effect                                                                                                                                              |
| --------- | ------------------- | ---------: | -------------: | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| free      | `dailyTokenQuota`   |    300,000 |     **50,000** | none — the 20,000/week ceiling already bound at 1/15th of it                                                                                        |
| free      | `monthlyTokenQuota` |     `null` |    **300,000** | none — `costCeilingMicroUsd` was already 300,000; listed for the same reason as unlimited's, because `null` looked unlimited and was not.           |
| unlimited | `weeklyTokenQuota`  | 30,000,000 | **20,000,000** | none — still 1.7x the monthly ceiling prorated to a week, so it cannot bind                                                                         |
| unlimited | `monthlyTokenQuota` |     `null` | **50,000,000** | none — `monthlyProviderCostCeilingMicroUsd` was ALREADY 50,000,000, so `null` never meant unlimited in practice; this makes the true bound explicit |

Effective monthly allowance, taking the smallest binding window:

| plan      | before |      after |           |
| --------- | -----: | ---------: | --------- |
| free      |  $0.09 |  **$0.30** | 3.4x more |
| unlimited | $50.00 | **$50.00** | unchanged |

Unlimited keeps unlimited chats and messages (`chatsPerDay` and
`messagesPerDay` stay `null`); what is now explicit is the fair-use boundary on
premium cloud spend that its own description already promised.

Free keeps $0.30 rather than dropping to $0.00. Its seeded description is _"Try
every frontier model with a small daily allowance"_; $0 makes that copy false and
closes the only funnel the 30-day trial has. Free's previously incoherent
`300,000/day` against a `20,000/week` ceiling (a real enforced allowance of about
$0.02 a week) is replaced by a widening `$0.05 / $0.15 / $0.30`.

### D3 — a two-bucket wallet

`GRANT` is the plan allowance; it resets each period and does **not** roll over.
`PURCHASED` is credit bought with money; it never expires and survives a
downgrade. Debits take GRANT first — spend the perishable half before the money
someone paid for. Refunds return to PURCHASED — returning cash as a bucket that
expires at month end would quietly confiscate it.

### D4 — behaviour at zero

Block PAYG only. Local models keep working, and AUTO routing **degrades to
local** rather than refusing. A user with an empty wallet still has a product.

### D5 — one reservation, not two

PAYG credit extends `RESERVE_QUOTA_LUA` and `WeightedUsageRecord` instead of
adding a parallel system. See [ADR-080](adr-080-one-reservation-not-two.md).

### D6 — the affordability clamp

`maxOutputTokens` is clamped to what the balance can pay for **before** the
provider call, so the hold is ≤ balance by construction:

```
affordableOutput = floor((available − inputCost) / outputRatePerToken)
maxOutputTokens  = min(requestedMax, affordableOutput)
if (maxOutputTokens < PAYG_MIN_VIABLE_OUTPUT_TOKENS) → 402 PAYG_CREDIT_EXHAUSTED
```

This is the change that makes the feature shippable at all. There is no fixed
8,192 default: `computeDefaultMaxTokens` in
`apps/claw-chat-service/src/modules/chat-messages/constants/output-token-bounds.constants.ts:59-68`
returns `ctxSize − promptTokens − OUTPUT_BOUNDS_SAFETY_MARGIN`, and with the
default context of 32,768 and a short prompt that is roughly **32,000 output
tokens** (32,512 at the limit). At $10 per million output tokens, one naive
worst-case hold is around **$0.32** — more than Starter's entire _daily_
allowance. Reserving the un-clamped worst case would have refused almost every
request on almost every plan.

With the clamp, the provider is physically incapable of producing a response that
costs more than the balance. The user gets a **shorter answer instead of a
refusal**, and "a user can never exceed their credit" becomes true by
construction rather than by reconciliation.

### D7 — the routing cost-budget scaffold is deleted

Superseded by this wallet. See [ADR-081](adr-081-retire-routing-cost-budget.md).

## Amendment (2026-08-29): credit is a SHARE OF THE PAYMENT

The original decision made `Plan.monthlyProviderCostCeilingMicroUsd` the credit
allowance. That was right about the arithmetic and wrong about the model.

**The allowance is now derived from what the user actually pays:**

```
monthlyGrant = activeMonthlyPrice.amountMinor × Plan.paygCreditPercentBps / 10000
```

Pay $20 on a 30% plan and $6.00 becomes connector credit. The rate is a column;
the amount never is. A repricing carries the allowance with it, and there is no
second number to fall out of step with the price it was supposed to track —
which is the same failure the original decision was written to avoid, one level
up.

`monthlyProviderCostCeilingMicroUsd` reverts to the meaning it always had: a
fair-use bound on TOTAL weighted spend across every provider, local compute
included. It is **not** the credit allowance. The two do not collide, because a
PAYG reservation passes `null` for every non-credit window
(`buildCreditLimits`) — the wallet is the sole dollar bound on a metered
request, so a user who buys credit can actually spend it.

### The rates, and why nobody's allowance moved

| plan      | monthly price | rate | derived grant | previous grant |
| --------- | ------------: | ---: | ------------: | -------------: |
| free      |            $0 |  30% |     **$0.00** |          $0.30 |
| starter   |            $5 |  30% |     **$1.50** |          $1.50 |
| plus      |           $10 |  30% |     **$3.00** |          $3.00 |
| pro       |           $20 |  25% |     **$5.00** |          $5.00 |
| team      |           $50 |  25% |    **$12.50** |         $12.50 |
| scale     |          $100 |  25% |    **$25.00** |         $25.00 |
| unlimited |          $200 |  25% |    **$50.00** |         $50.00 |

The seeded ceilings were already exactly 30% or 25% of each plan's price, so
every paid tier grants precisely what it granted before. Only the derivation
changed.

**Free is the one real change, and it follows from the model rather than a
separate decision: a $0 price converts to $0 at any rate.** Free keeps local
models and its token allowance; it no longer carries $0.30 of paid-connector
spend. `plan-catalog.json` corrects Free's description in the same change,
because "Try every frontier model with a small daily allowance" is a promise a
$0 conversion cannot keep, and shipping the code without the copy would have
left the product lying about itself.

### Top-ups sell at face value

`CREDIT_TOPUP_RATIO_BPS = 10000`. Pay $10, get $10 of credit.

The original 0.60 was double-charging. The margin already lives in the plan,
where only `paygCreditPercentBps` of the subscription converts and the rest buys
everything else the plan includes. Taking a second cut on a top-up charges the
customer twice for the same margin. A top-up buys nothing but provider spend, so
it sells at cost.

The consequence is accepted and is not an oversight: the gateway's fee on a
top-up comes out of the platform's pocket. Recorded in
`docs/business/topup-pricing.md`.

Because a `CreditPackageVersion` is immutable, correcting an install that
already seeded 0.60 means RETIRING the active version and publishing the next —
`prisma/seeders/credit-package-repricing.seeder.js`, not an edit to the original
seeder, whose `findUnique`-then-create guard would have skipped the existing row
and changed nothing.

## Consequences

**Gained:**

- One number, one meaning. The billing page, the quota engine and the margin
  control are the same figure, so the UI can never advertise more than the
  enforcer allows.
- `reserveWeighted` and `WeightedUsageRecord`, written and never called, are now
  the production path.
- Every plan's allowance went up. The migration is strictly generous.

**Accepted — this ADR reverses a documented decision.**
`plan-and-quota-specification.md:64` and `billing-threat-model.md:108` both state
the cost ceiling is internal and never returned to a user. It now is, on purpose:
the user asked for a visible dollar allowance, and the only alternative was to
publish a duplicate of a number we were already enforcing.

The threat those two documents guarded against was **margin inference** — a user
deriving the platform's per-model markup from an error payload. That guard
survives in a narrowed form and is now a rule rather than a convention: the
_allowance_ is public, while the per-model provider **rate**, the margin and the
internal cost ceiling of any other user remain private. Error payloads carry
`errorCode`, `availableMicroUsd` and `requiredMicroUsd`, beside the envelope every
error carries. No rate, ceiling or margin — enforced by
[rule 37](../../rules/37-payg-credit-integrity.md).

**Accepted — the ceiling is now a customer-visible commitment.** Lowering it is a
pricing change with notice obligations, not an operational tuning knob it used to
be. `docs/business/plan-allowances.md` is the authority for the number, and
`docs/business/rollout-and-notice.md` for changing it.

**Accepted — an admin override survives, and a fresh install does not.** The
allowance seeder only rewrites rows still holding the old value, so an operator's
tuned figure is preserved and reported as skipped. The consequence is that two
installs of the same version can enforce different allowances, which is correct
but must be read from the table rather than assumed from the release.

### Assumptions recorded rather than left implicit

| #      | Assumption                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1** | Top-up SKUs are fixed, server-priced packages: $5 / $10 / $25 / $50 / $100.                                                                                                                                                                                                                                                                                         |
| **A2** | The package price→credit ratio is a column on `CreditPackageVersion`, seeded at **0.60**, not 1:1 — 1:1 books negative gross margin once gateway fees are paid. Operator-tunable without a deploy.                                                                                                                                                                  |
| **A3** | Ollama **Cloud** connectors default to `isPayAsYouGo = false`. The admin toggle is the lever; the residual is recorded with its mechanism in [ADR-082](adr-082-payg-classification-grain.md).                                                                                                                                                                       |
| **A4** | Credit is a **non-withdrawable, non-transferable service allowance**. Refunds are capped at the _unspent_ `PURCHASED` balance. ToS copy is required before the flag goes on.                                                                                                                                                                                        |
| **A5** | The reservation covers the **clamped** worst case (D6) and is reconciled on finalize.                                                                                                                                                                                                                                                                               |
| **A6** | An unpriced model on a PAYG provider is **blocked, never free**. A PAYG connector may never resolve through the local-compute zero-rate fallback.                                                                                                                                                                                                                   |
| **A7** | "One commit, one gate run" cannot be met. `.husky/pre-commit` runs `lint-staged` + `knowledge:*` + `affected typecheck --staged` on every commit and never consults the gate receipt, so N commits mean N pre-commit runs. What is honoured: zero gate runs during implementation, one scoped pass at the end, and `gates:receipt` so pre-push skips the duplicate. |

## Alternatives considered

**A new `Plan.monthlyPaygCreditMicroUsd` column.** The original proposal, and the
one this ADR exists to reject. It introduces a third name for one number with the
smallest binding first, so the UI advertises $1.50 and the enforcer refuses at
$0.75 with an error code the UI never mentions. Every plan edit would then have to
keep three columns coherent by hand.

**Token-only quotas with better cost weights.** Keep the existing token windows
and improve the per-model weighting so expensive models consume more tokens.
Rejected because the user-visible unit stays a token, which is exactly the unit
customers cannot reason about — "how many tokens is a long code review?" has no
answer, while "how many dollars" has one. It also leaves the platform's real
exposure (dollars) inferred from a proxy.

**Hard model gating per plan.** Restrict expensive models to expensive plans and
drop spend accounting entirely. Rejected because it caps the product rather than
the cost: a Pro user running one frontier model all day still costs an unbounded
amount, and a Free user who wants to try one frontier answer cannot. `ModelAccess`
rules remain, but as a product decision, not a cost control.

**Enforce the ceiling but keep it hidden.** Ship the wallet and the clamp and show
the user only a token figure. Rejected because it produces the worst outcome of
all: real dollar enforcement, no dollar visibility, and refusals the user cannot
predict or act on.

## Known gaps

- **`U7` — admin routing replay and shadow evaluation are unmetered.** The path
  is real, reaches billed providers, and is deliberately left uncharged:
  `apps/claw-routing-service/src/modules/routing/managers/router-shadow-evaluation.manager.ts:138`
  records it in a comment at the call site. The context is rebuilt from a stored
  `RoutingDecision`, and that table has **no `userId` column**, so there is
  genuinely no user to charge; inventing one would bill a customer for an
  operator's replay. Closing it needs `RoutingDecision.userId` (a migration, plus
  a decision about back-filling historical rows that have no recoverable owner)
  and an operator-scoped budget rather than a user wallet.
- **Ollama Cloud is unmetered by default.** `OLLAMA_CLOUD` is a routing-only
  provider name connector-service does not carry, so it resolves unclassified and
  therefore free. That is what A3 chose; flipping it is an admin toggle, not a
  code change.

## Validation

Unit tests assert the clamp is inescapable (a request whose clamped
`maxOutputTokens` × output rate exceeds the balance cannot be constructed), that
ten parallel requests against a balance funding exactly one produce exactly one
`CONSUMPTION` row and nine 402s, and that `wallet.grant + wallet.purchased` equals
the sum of ledger deltas for every fixture user. Seeder tests assert
`monthlyTokenQuota == monthlyProviderCostCeilingMicroUsd` for every plan.

## Rollback

Flip `SystemSetting` `payg.credit.enabled` to `false`. Nothing is metered; the
schema stays forward, because every migration in this flagship is additive.

**After the first `CreditLedgerEntry` with `kind = 'TOPUP'` exists, a user has
paid real money and rollback is no longer symmetric.** Corrections become
compensating ledger rows, and the credit tables must never be dropped —
payment-service still holds `CheckoutSession` rows with `purpose = 'CREDIT_TOPUP'`
referencing `creditPackageId` with no foreign key to stop you. Full procedure:
[`docs/11-runbooks/runbook-payg-credit.md`](../11-runbooks/runbook-payg-credit.md).

## Addendum (2026-10-01): F108 - the settled cost is shown back to PAYG users only

**Decision (owner, 2026-10-01, the recommended default of
[`coding-agent-backend-decisions-2026-10.md`](../14-risk-debt/coding-agent-backend-decisions-2026-10.md) section F108).**
Settlement used to be invisible to the caller: `POST /internal/credit/finalize` answered 204
and `PaygMeter.finalize` returned `void`. It now answers 200 with a small additive body, and
chat-service's runtime-v2 loop turns that into a `run.usage` journal event carrying
`costMicros`, which the coding-agent extension already exports as `clawai.cost`.

**Contract.**

```ts
// POST /internal/credit/finalize -> 200   (was 204; callers that ignore the reply are unaffected)
type PaygFinalizeOutcome = {
  settled: boolean; // false: unknown reservation, or a replay of one already settled
  billingMode: 'PAYG' | 'SUBSCRIPTION' | 'UNKNOWN';
  settledCostMicroUsd?: number; // present ONLY when billingMode === 'PAYG'; integer micro-USD; 0 is valid
};
```

**Who is PAYG.** auth-service decides (rule 37 item 9), from the assignment in force
(`PlansRepository.findEffectiveProvenance`, the same selection the entitlement gate uses):
`FREE_DEFAULT` and not a trial is `PAYG` (no subscription, so metered spend is drawn from
credit the user bought); `PAID_SUBSCRIPTION` is `SUBSCRIPTION`. **Everything else is
`UNKNOWN`** and is treated exactly like `SUBSCRIPTION`: trials (nothing is charged),
`ADMIN_GRANT`, `PROMOTIONAL`, `MIGRATION`, a missing assignment, an administrator, a user the
repository cannot find, a lookup that throws, and any `EntitlementGrantType` added later.
A new grant type therefore starts hidden, never disclosed.

**What number.** The amount CHARGED to the wallet (`CreditSettlement.chargedMicroUsd`), not the
priced `actualCostMicroUsd`. They are equal unless a provider overruns the clamped ceiling, where
the charge is capped at the hold; showing the priced figure there would reveal more than the user
paid. This is a deliberate narrowing of the brief's wording ("return `actualCostMicroUsd`").

**Fail closed on both ends.** auth omits the cost field for every non-PAYG reply and for a charge
that is not a safe integer. `PaygMeter` independently drops the cost unless it positively sees
`billingMode === 'PAYG'` and a non-negative safe integer, so an older or newer auth-service, an
unrecognised mode, or a malformed body can only ever remove the disclosure. chat-service never
copies the field anywhere but the `run.usage` event, and that event carries `costMicros` and
nothing else: no provider, model, rate, ceiling or margin.

**Amended 2026-12-28.** `run.usage` is now written for every user and also carries the call's token counts
(`turnInputTokens`, `turnOutputTokens`, `turnCachedInputTokens`) for the live count in the agent panel.
`costMicros` is still present for PAYG only, and no provider, model, rate, ceiling or margin is added.

**Disclosure analysis.** See
[billing-threat-model.md, "Settled cost in runtime events (F108)"](../03-architecture/billing-threat-model.md).
In short: a PAYG user is charged that number, so showing it adds nothing they do not pay; a
subscriber would learn per-call provider cost from it, so it is withheld.

**Not changed, and worth the owner's attention.** `GET /credit/me/ledger` already returns every
user, subscribers included, one `CONSUMPTION` row per metered call with `amountMicroUsd`,
`provider`, `model` and `surface` (`toLedgerEntryView`). That per-call debit is therefore already
visible to subscribers outside the event stream. F108 does not widen it and does not narrow it;
the event stream simply does not add a second door for subscribers. Whether the ledger itself
should stay per-call for subscribers is a separate product decision.

## Related

- [ADR-079](adr-079-auth-model-price-cache.md) — where auth learns prices
- [ADR-080](adr-080-one-reservation-not-two.md) — one reservation
- [ADR-081](adr-081-retire-routing-cost-budget.md) — the retired scaffold
- [ADR-082](adr-082-payg-classification-grain.md) — where PAYG is decided
- [ADR-083](adr-083-credit-topup-checkout-purpose.md) — the top-up purpose
- [`docs/03-architecture/payg-credit.md`](../03-architecture/payg-credit.md) — the mechanism
- [`docs/02-business-product/payg-credit-spec.md`](../02-business-product/payg-credit-spec.md) — intent and acceptance criteria
- [`docs/business/plan-allowances.md`](../business/plan-allowances.md) — the authoritative dollar figures
- [`rules/37-payg-credit-integrity.md`](../../rules/37-payg-credit-integrity.md)
