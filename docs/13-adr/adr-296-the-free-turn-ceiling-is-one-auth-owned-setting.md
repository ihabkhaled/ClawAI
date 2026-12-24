# ADR-296: The free-turn ceiling is one auth-owned setting, delivered to chat in the entitlements payload

- Status: Accepted (2026-12-12). First money conversion under [ADR-295](adr-295-business-and-operational-numbers-are-registry-settings.md).
- Related: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md), [ADR-142](adr-142-free-allowance-on-credit-connectors.md), [ADR-161](adr-161-used-up-credit-falls-back-to-an-included-model.md), [rules/28](../../rules/28-billing-integrity-and-api-contracts.md)

## Trade-off note (rules/76 item 11)

- **Change.** `FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD` (auth-service, `credit-free-allowance.constants.ts`) and
  `CREDIT_GUARD_ALLOWANCE_COVERS_TURN_MICRO_USD` (chat-service, `credit-guard.constants.ts`), both 150,000 micro-USD ($0.15), become one
  registry setting `auth.freeTurnCeilingMicroUsd` (Int, min 10,000, max 1,000,000, danger `dangerous`, applies to the next call).
  `THREAD_FREE_REFUNDS_PER_DAY` becomes `auth.threadFreeRefundsPerDay` (Int, 0 to 20, danger `caution`, default 5).
- **Trigger.** Money path, a public contract (the entitlements payload) and more than ten files. An independent panel of three Sonnet 5.5
  agents (money risk, ops and rollback, contract and migration) answered from the code; all three reached the same recommendation.
- **Options.** (1) One auth-owned key, chat receives it inside `paygWallet.turnCeilingMicroUsd` (chosen). (2) A chat-side registry table for its copy
  (rejected: two owners for one number is the defect ADR-295 names). (3) A new internal GET on auth read by a chat cached reader (runner-up: a
  new hot-path dependency and a cold-start refusal across the network for one number; revisit when three or more money keys must cross services).
- **Cost.** One optional field on a payload chat already reads per turn, one new key in the existing auth registry, no new table, no migration.
- **Risk if wrong.** An admin typo at the $0.50 (500,000) ceiling would let a Free user with ten requests a month (the seeded count; production gives 1, checked 2026-12-24) cost about $5 instead of
  $1.50; a plan's own ceiling, the Free meter and the per-request clamp still cap it. A zero ceiling would refuse every free request, so the minimum
  is above zero. A refund cap of 1,000 would make failing a Thread job a free generation, so the maximum is 20.
- **Rollback.** `DELETE` the key (the seeded default returns, audited, no deploy); an older auth image ignores the tables and reads its constant.
- **Fallback if the registry is down.** Auth reads its own database. After the first load the reader keeps the last good value; before it, the
  ceiling key refuses (fail closed for money) and the refund key uses its default (the conservative cap). Chat holds no registry: an absent or
  unusable field reads as "no guard", the existing behaviour, so the guard can only narrow a turn and never break one.
- **Decision.** Option 1. The effective free-request ceiling stays `min(setting, planCeiling / limit)`, so a global setting never lifts liability
  above a plan's own ceiling. `monthlyProviderCostCeilingMicroUsd` and `creditConnectorFreeRequestsPerMonth` stay plan fields (per plan data).
  Chat deletes its constant and keeps no fallback copy.
- **Dissent.** None on the choice. The money lens asked for a test that an open free hold is unaffected by a later change (the hold settles on the
  amount stored on its row), and the ops lens for the registry health counters on `/metrics` and a change alert before an admin edits a money key.

## Mixed-version rule

Deploy auth first (the field is additive and optional). Old chat ignores it and keeps its constant; new chat with an old auth reads no field and
applies no guard. Do not edit the ceiling until chat is also on the new build, or the guard and the admit disagree for a short time (a routing
preference, never a charge: auth stays the authority on what is charged).

## Kept as constants, with the reason

- `PAYG_RESERVATION_TTL_MS`: derived from the 600 s call ceiling, the 5 minute sweep and the Redis hold TTL; lowering it reclaims live holds
  and loses the charge. Invariant until the whole group moves together.
- `PAYG_MAX_ADMIN_ADJUSTMENT_MICRO_USD`: a security bound on what a compromised administrator can mint; a settings editor must not raise its own.
- `CREDIT_TOPUP_RATIO_BPS`, `DEFAULT_COOLING_OFF_HOURS`, `DEFAULT_GRACE_PERIOD_MS`: no production reader (the live grace value is payment-service's
  `BILLING_GRACE_PERIOD_MS`); pricing is a package version (rules/28). Payment-service gets its own registry in a later slice.
