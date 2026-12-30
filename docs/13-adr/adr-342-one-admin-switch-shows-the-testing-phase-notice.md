# ADR-342: One admin switch shows the testing phase notice

- Status: Proposed
- Date: 2026-12-30
- Asked by: the owner

## Context

Prices and plan limits are still being tuned. They depend on outside services and on usage. The owner ordered that the
pricing, Deep research, terms, refund and in-app plan surfaces say so, in every language, until an admin hides it. The
product also has a Free trial, so the words must not be read as that plan.

## Decision

1. One key set, `billing.pricingStage.*`, and one component. No page words it on its own.
2. One registry setting, `auth.billing.pricingStageNotice.enabled` (default on), served by the public read-only
   `GET /api/v1/credit/pricing-stage` under the nginx location that already exists.
3. Public pages read it on the server, so the words are in the first HTML. Signed-in screens read it from the browser.
4. A failed read shows the notice. Dropping "prices are not final" by accident is worse than showing it for a short
   outage after it was switched off.
5. The notice adds no promise and removes none.
6. The same answer carries the Deep research cancel and option rule as two shares, read live from
   `auth.deepResearchOptionRefundThresholdBps` and `auth.deepResearchOptionFullPriceBps`. It is null until the setting
   `deep_research.price_policy_cutover_at` exists, because the rule is not true before the price switch. One key set,
   `billing.deepResearchRule.*`, with the percentages as placeholders. A failed read says no rule: never a guessed
   number. The margin, vendor costs and the success line are never in the answer.

`auth.deepResearchPricePhase` (TRIAL or FINAL, not read yet) stays for the price rule's terms version. The notice here
covers every price, not only Deep research, so it keeps its own switch.

## Consequences

- Home, pricing, terms, refund, Deep research and Highlight Studio renders make one more request to auth-service, at most
  two seconds, with no token.
- A new surface that states a price or limit has to draw the component (rule 66); no test finds a surface that forgets.

## Alternatives

- A build flag or environment variable: needs a release to hide; rule 76 says it is a setting.
- A field on the plan catalogue answer: the terms and refund pages would load the whole catalogue with a service token.
- Text inside each legal and marketing content file: many copies, and hiding it would need a release.
