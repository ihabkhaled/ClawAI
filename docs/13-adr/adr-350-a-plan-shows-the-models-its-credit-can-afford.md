# ADR-350: A plan shows the models its monthly model credit can afford

- Status: Accepted, shipped switched off
- Date: 2026-12-30
- Asked by: the owner ("a weak plan must not include expensive models", then a dynamic calculation)

## Context

Every paid plan reached every cost class. Plan names or price thresholds would need a code or data change whenever a
price moved.

## Decision

1. A plan shows a model only if its model credit for the period buys at least N tokens of it at the blended price.
   Credit is the subscriber's own price version times its credit share. A plan with no credit is judged by its monthly
   provider cost ceiling; no ceiling means no limit.
2. Settings (auth, group Billing): `auth.billing.modelAffordability.enabled` (off), `.tokens` (1,000,000),
   `.inputShareBps` (7500) and `.periodDays` (30). The 75/25 mix is an assumption: real usage was not available when
   this was built.
3. The highest priced plan on sale shows every model, so no model disappears from all plans.
4. An administrator can force a model or a cost class to show or hide per plan
   (`plans.affordability_show` / `affordability_hide`). Order: model hide, model show, class hide, class show, top
   plan, budget.
5. Computed on read, never stored. auth puts the hidden keys in the entitlements answer (`hiddenModels`); the shared
   access check refuses them, runtime admission refuses them, and chat sends them to routing as `deniedModels`.
6. Admin page `/admin/plans/model-affordability` previews any numbers before they are saved and shows each hidden
   model with what the credit buys.

## Consequences

- Turning it on can take models from current subscribers. Read the preview per plan first.
- Models priced per picture, second or character are not covered; class rules still apply to them.
- The rule limits which models a plan reaches, not what a request costs: credit holds are unchanged. If the price list
  was never read, or a model has no token price, the credit rule hides nothing; a model forced off by name stays hidden
  (switch on).
- Deploy auth, routing and chat together. An older consumer ignores `hiddenModels`.

- An override is a cost class or `PROVIDER/model`; anything else is refused. A hidden model is also hidden under
  every media adapter name of its connector (`IMAGE_*`, `VIDEO_*`, `AUDIO_*`). One unreadable price row drops only
  that row.

## Alternatives

- Plan names or price thresholds: both replaced by the owner.
- Storing each plan's list: goes stale with every price change.
