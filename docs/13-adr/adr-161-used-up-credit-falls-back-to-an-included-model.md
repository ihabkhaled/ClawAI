# ADR-161: A used-up credit model falls back to an included model, with a notice

**Status:** Accepted

**Date:** 2026-10-07

## Decision

When a credit model is refused because the user's connector credit or free credit-model requests are used up (or this prompt costs more than the credit left), the turn moves to a model that needs no credit (a PAYG-exempt provider such as the included cloud models or a local model) instead of ending in an error. The answer carries `metadata.creditFallback` (`CREDIT_EXHAUSTED`, `FREE_ALLOWANCE_EXHAUSTED` or `PROMPT_TOO_EXPENSIVE`, plus the model the user wanted) and the bubble says, in the user's language, that the credit was used up, which model answered, that no credit was used, and how to get the model back (add credit or upgrade).

- Applies to a picked model (MANUAL_MODEL) and to AUTO. It reverses the earlier rule that a picked model's own credit refusal reaches the user as an error.
- Once the credit itself is gone, only included models are tried. A "this prompt is too expensive" refusal leaves cheaper credit models in play.
- A refusal costs nothing, so it does not use up the picked-model substitute allowance.
- Routing always ends the substitute list with an included model when one is eligible.
- If no included model is on offer, the user still sees the credit refusal (the upgrade notice).
- Plan/exposure (403) and quota (429) refusals are unchanged: they are the user's answer.

## Rationale

The owner asked that a user who has spent their plan's connector credit keeps getting answers and is told what happened. An error ends the conversation for no good reason when an included model could answer. The notice keeps it honest: the model changed, no credit was touched, and the way back is stated.

## Consequences

No credit is ever spent on the fallback (included providers are exempt from the meter). The answer may come from a weaker model than the one picked, which is why the notice is mandatory and why it replaces the generic "X failed" notice for this case. Billing, plan limits and the free allowance counters are unchanged. QA: `docs/qa-evidence/2026-10-07-credit-fallback-plan-rounds.md`.

## Amendment 2026-11-02: the user chooses FALLBACK or STOP

The fall-back is now a per-user setting. `User.creditFallbackMode` (enum `CreditFallbackMode` in `@claw/shared-types`, column default `FALLBACK`, idempotent migration `20261102100000_add_user_credit_fallback_mode`) holds `FALLBACK` (the default, the behaviour above) or `STOP`.

- **STOP:** the turn ends with the original 402 credit refusal; no included model answers. Set through `PATCH /users/me/preferences` (`creditFallbackMode`), returned by `/auth/me`, and carried in `GET /internal/users/:id/entitlements` as the optional `UserEntitlements.creditFallbackMode` (absent means `FALLBACK`). Entitlements are fetched fresh per call, so there is no cache to go stale.
- **chat-service:** `AccessControlService.creditFallbackModeFor`. The candidate chain reads the mode lazily, only after the first 402 (a turn that never hits a credit refusal costs no extra call). Under STOP `skipChainCandidate` skips every remaining candidate (`creditFallbackStops`, `skipsAfterCreditStop` in `utilities/credit-fallback.utility.ts`, the `creditStopped` flag in `candidate-chain.utility.ts`), so the chain ends in the original refusal. Spec: `credit-fallback-mode.spec.ts`.
- **Unchanged:** a provider outage (not a credit refusal) still falls to a substitute under STOP. Routing's `withIncludedSafetyNet` is unchanged; the choice is made in chat-service, not in the routing list. Plan (403) and quota (429) refusals are as before.
- **Web:** a settings card (`components/settings/credit-fallback-mode-card.tsx`, `hooks/settings/use-credit-fallback-mode.ts`), 5 `settings.creditFallbackMode*` keys in 13 locales.
- **Proved live (2026-11-03):** local Free user with the allowance used up, same AUTO prompt. FALLBACK: an OLLAMA model answered. STOP: GEMINI refused with `PAYG_FREE_ALLOWANCE_EXHAUSTED` and nothing substituted. QA record `2026-11-03-credit-stop-vs-fallback-live`. A picked (manual) model turn needs routing to name substitutes; none were named in dev, so FALLBACK showed the refusal there too.

## Amendment 2026-11-23: a Free or Starter user's picked model had no substitutes

The 2026-11-03 gap was a bug, not a dev quirk. A cost-class plan (`ALLOW_COST_CLASSES`: Free, Starter) has no model list, so chat-service sends the deny-all key in `allowedModels`. Two defects made routing read that as "allowed nothing": the main send (`publishMessageCreated`) did not put `allowedCostClasses` on `message.created` (regenerate and edit did), and routing's candidate filter read only the list. Every Free and Starter user got `eligible=0`: no picked-model substitute, no cloud-router AUTO candidate, and a named-model request always "not in plan".

- **chat-service:** the send now carries `allowedCostClasses`; `message-created-publishers.spec.ts` fails any publisher without it.
- **routing-service:** `PlanRoutingAccessManager.allowedKeys` is the one plan reading for `CloudRouterEligibilityManager` and `NamedModelRequestManager`. A cost-class plan's classes are resolved through `ModelCostService.resolveCostClasses` (the send gate's lookup, so an unpriced model is never offered), only for models that could be offered (exposed, or that provider's models for a named request).
- **Proved live (2026-11-23):** `scripts/qa/live-credit-fallback-manual-pick.mjs`, 6/6. Free user, allowance used up, GEMINI picked. FALLBACK: `OLLAMA/gemma4:31b` answered with `creditFallback.reason FREE_ALLOWANCE_EXHAUSTED`; routing named 5 substitutes from 25 eligible (was 0). STOP: GEMINI refused with `PAYG_FREE_ALLOWANCE_EXHAUSTED`, nothing substituted. QA record `2026-11-23-cost-class-plan-routing-and-pending`.

## Amendment 2026-12-12: AUTO spends plan allowance first and purchased credit last (the credit guard)

**Trigger.** The owner saw AUTO answer a short message with `OPENAI/gpt-4.1` while the progress first showed `OLLAMA_CLOUD/gpt-oss:120b`, with unused daily allowance and about $1 of credit. Production logs showed what happened: `OLLAMA_CLOUD/gpt-oss:120b` is the **router** (the model that classifies the message, `emitRouterStarted`), not an attempted answer. Routing's cloud router chose `OPENAI/gpt-4.1` (confidence 0.99, 30 eligible deployments) and built a 6-candidate chain with it first. Nothing refused or failed; the router has no knowledge of the wallet, so a free included model was never preferred.

**Charge check (no defect found).** The price row is the published list price (`OPENAI/gpt-4.1` $2 in / $8 out / $0.50 cached per million, PREMIUM, ESTIMATED; `gpt-4.1-mini` $0.40 / $1.60). A settled production PAYG row for `gpt-4.1-mini` (459 in, 13 out) charged 205 micro-USD = ceil(459 x 0.4 + 13 x 1.6) = ceil(204.4). The owner's own turn was `ADMIN_BYPASS` (`is_payg = false`): no credit moved, and the plan windows counted 1,364 RAW tokens (1,352 + 12), which is how token windows count for any non-PAYG call (`weightedTokens = actualTotalTokens`), not a price. Ollama cloud models carry no price row and are PAYG-exempt (`isPaygExemptProvider`), so they are free to the user. "Flag as $0" would mean exactly that: an exempt provider, never a zero rate on a metered one (`isLocalComputeFallback` stays blocked).

**Decision.** In an AUTO turn, a paid candidate that would reach the user's PURCHASED credit is not dialled while an included (PAYG-exempt) candidate can still answer. Order: plan allowance first, purchased credit last, never silently. A picked (manual) model is the user's own choice and is unchanged.

- **The guard** (`CreditGuardManager`, `utilities/credit-guard.utility.ts`): for a credit-spending provider (`PAYG_DEFAULT_PROVIDERS` minus the exempt set; a preference only, auth still decides what is charged) it reads `AccessControlService.creditGuardFactsFor` once per turn, lazily (an included first pick never reads it). "Would spend purchased credit" = `paygWallet.purchasedMicroUsd > 0` and `paygWallet.grantAvailableMicroUsd < paygWallet.turnCeilingMicroUsd`. Since 2026-12-12 (ADR-296) the ceiling is auth's registry setting `auth.freeTurnCeilingMicroUsd` (seeded 150,000, the ADR-142 per-request ceiling), sent in the same payload; chat holds no copy, and a missing or unusable ceiling means no guard (this amendment first named a chat constant, now deleted). Auth adds `paygWallet` (the grant bucket net of open holds, and the purchased bucket, integer micro-USD) to the entitlements payload; null for an administrator, with metering off, or when the wallet cannot be read, and then there is no guard.
- **Three settings, enforced in the chain.** `ASK` and `FALLBACK` set the paid candidate aside for a second pass, so the included model answers first; STOP ends the turn with the credit refusal (402 `PAYG_CREDIT_EXHAUSTED`, the existing upgrade notice) before any hold is taken. Plan allowance covering the turn, no purchased credit, a first pick that is included, or no readable facts: every setting runs as before.
- **Credit last.** If no included candidate is left (none on the chain, or they all failed) the set-aside paid model runs in the second pass and the answer carries `creditFallback.reason = CREDIT_USED_NO_INCLUDED_MODEL`. STOP never spends: it refuses.
- **Notice.** The answer metadata gains `creditFallback.reason = WOULD_SPEND_CREDIT` and `creditFallback.mode` (`ASK` | `FALLBACK`). The bubble banner (no popup) says the paid model was skipped because it would use credit and no credit was used; in ASK it also links to Settings.
- **The setting.** `CreditFallbackMode` gains `ASK`; `FALLBACK` keeps its stored value and is labelled "Auto-free" (so a rolling deploy and every existing account keep working and keep today's silent swap); `STOP` is unchanged. New accounts start on `ASK` (column default changed by migration `20261212100100`; the value itself is added alone by `20261212100000`, because PostgreSQL cannot use a value added in the same transaction; existing rows are untouched). Settings card: three options, 13 locales.
- **Ask vs Auto-free is only the wording.** The simplest consistent reading of the owner's decision: both swap to the free model before spending credit, so the server does the same for both; what differs is the notice (Ask: explicit banner with the link; Auto-free: today's small notice). A real "ask first" round trip was rejected: the owner chose banner only, no popup.
- **Not changed.** The refusal path of this ADR (a credit model refused, then an included one answers) and the picked-model substitutes. Routing's ranking is untouched on purpose: the guard works from the chain routing already returns (it always lists Ollama cloud models when that connector is healthy), so no model is skipped silently and a chain without an included model still answers.
- **Amended by [ADR-296](adr-296-the-free-turn-ceiling-is-one-auth-owned-setting.md).** The $0.15 threshold is no longer a chat constant: it is `paygWallet.turnCeilingMicroUsd` from auth's entitlements payload. Absent, not a number, not a safe integer or not above zero = the guard does not fire (never clamped, never guessed).
- **Honest limits.** The allowance cover is a threshold, not the turn's exact price (chat-service does not know the price; auth does). A turn that straddles the allowance boundary may use a little purchased credit. A provider that is not in `PAYG_DEFAULT_PROVIDERS` is not guarded. STOP in AUTO refuses even when the router's pick was a free model that comes after a paid one.
- **Proved:** `__tests__/credit-guard-chain.spec.ts` (each of the three settings, the allowed paths, credit last, facts unreadable, manual untouched), `utilities/__tests__/credit-guard.utility.spec.ts`; auth `entitlements.service.spec.ts` (`paygWallet`) and the DTO spec; frontend `credit-fallback-notice.test.tsx`, `credit-fallback-mode-card.test.tsx`, `use-credit-fallback-mode.test.ts`; live `scripts/qa/live-credit-guard-auto.mjs`.
