# 46 — Token quota enforcement and window integrity

**Status:** active · **Owner:** billing · **Introduced:** 2026-09-15

A quota that is measured after the fact is not a limit. It is a receipt.

## What went wrong

Production showed a user 150 tokens past a hard daily limit; local reproduction
put the same account **1,655 tokens over a 20,000 limit** in a single request.
Three separate defects stacked:

1. `assertQuotaRemaining` admitted any request while `remaining > 0` and
   reserved **nothing**. One token left bought a full-length reply.
2. `recordUsage` finalised with `estimatedTokens: 0`, so the entire measured
   cost landed after the answer was already delivered.
3. Only the DAY window existed on the chat path. `weeklyTokenQuota` and
   `monthlyTokenQuota` were configured on every plan, shown on the billing
   page, and enforced by nothing.

And a fourth, found while fixing them: `finalize()` incremented the day counter
without ever setting a TTL. A user whose first write of the day came from
`finalize` — which is every chat user, because chat never calls `reserve` —
carried that counter **forever**.

## The rules

1. **Count the prompt BEFORE the call.** It is the half that can be known
   exactly. A user who cannot afford to ask is refused, not billed for finding
   out. This holds for EVERY chat path that publishes `message.created` — send,
   regenerate and edit-and-rerun (ADR-132; both used to skip the check, and the
   edit checks BEFORE it deletes anything) — and each carries `allowedModels` +
   `modelAccessMode` so routing's plan gate sees the real plan. Enforced by
   `message-created-publishers.spec.ts` (chat-service), which fails for a new
   publisher without the access mode. One recorded exception: a Runtime V2
   start that NAMES a model omits the mode, which routing reads as restricted
   (fail-closed). A Runtime V2 AUTO start sends the whole plan, and the routed
   pick is checked again before it is called.
2. **Clamp the output to what is left.** `maxOutputTokens` is sized to the
   remaining allowance, so the reply physically cannot overrun. Below
   `MIN_USEFUL_OUTPUT_TOKENS` refuse instead of clamping — a three-token stub is
   not an answer.
3. **Every configured window is enforced, and the TIGHTEST one wins.** Day,
   week and month. A user with day headroom and no month headroom is refused on
   the MONTH, and told so — reporting it as a daily block tells them to come
   back tomorrow when they must wait weeks.
4. **`limit: null` is unlimited, `0` is disabled.** Never collapse them.
5. **A missing `windows` array falls back to day-only, never to "no limits".**
   An older service build must degrade to less permissive, not more.
6. **Every window counter moves together and gets its reset TTL on first
   write.** A counter with no expiry is a permanent ban.
7. **Every client spends one meter through one gate.** A coding-agent model call
   passes the same windows and output ceiling as a web send, at the chokepoint,
   counting calls in flight (`admitAgentCall`, the lab seam). A gate at the
   start of a run does not cover the calls after it.
   The same gate also refuses when auth-service reports `providerCostReached`: the plan's
   monthly limit on real provider cost (`PROVIDER_COST_BUDGET_EXCEEDED`).
8. **An admission never writes a counter it will not settle.** The agent's start
   added an estimate to the day key web chat uses and never took it back: one
   2,864-token run moved the day counter by 6,974.
9. **One metered call, one usage row.** The quota record names the credit hold
   that already wrote and settled the row; any doubt keeps the row.
10. **A refusal keeps its code on every client**, and no retry or correction may
    swallow it. An agent run ends `run.failed` (quota, trial, plan) or
    `run.paused` (credit); both are final.

11. **Which app is a statistic, never a rule.** Sessions, presence and usage rows name the app (web, VS Code,
    command line) as the client declared it. No window, gate or price may read it ([ADR-238](../docs/13-adr/adr-238-one-meter-and-one-client-dimension.md)).

12. **A daily count limits use, not rows that still exist.** A limit read from live rows is given back by a delete.
    Keep a counter, written with the insert it counts, under the same lock.
13. **An allowance is enforced only by a call that answers.** Reserve before the work, consume what was delivered,
    release the rest. A route that only records cannot refuse. A new enforcement must first prove that no plan loses
    access it has: a missing rule that never refused must keep not refusing.
14. **Stop never refunds a request the provider already has, and an accepted Stop leaves no reply.** Finalize such a
    call once (prompt estimate plus what reached us) and count the same tokens; release only a hold whose request was
    never sent. Write the step that a cancelled run refuses (the journal) before you store anything: a check made
    earlier leaves a window in which the reply is saved anyway. Acceptance: `scripts/qa/live-shared-meter-m3.mjs`.

All four of rules 7 to 10 were live on 2026-11-30: with the week counter over its limit the web
answered `429 QUOTA_WEEKLY_EXCEEDED` while a headless agent run completed, and
every metered call wrote two usage rows. Acceptance:
`scripts/qa/live-shared-meter.mjs`.

## Where this lives

- `apps/claw-chat-service/src/modules/chat-messages/utilities/quota-headroom.utility.ts`
- `apps/claw-chat-service/src/modules/chat-messages/constants/quota-window-error.constants.ts`
- `apps/claw-auth-service/src/modules/quota/services/quota.service.ts`
- `apps/claw-auth-service/src/modules/quota/utilities/quota-window.utility.ts`

Related: [`rules/28-billing-integrity-and-api-contracts.md`](28-billing-integrity-and-api-contracts.md)

## Enforcement

- Mechanism: `apps/claw-chat-service/src/modules/chat-messages/services/__tests__/message-created-publishers.spec.ts` - a new publisher without the access mode fails.
- Mechanism: `apps/claw-auth-service/src/modules/plans/utilities/__tests__/quota-window-coherence.utility.spec.ts` - quota windows stay coherent.
