# ADR-311: A Deep research is bought with a budget, and every job stops at its money cap

- Status: Accepted (owner decisions, 2026-12-18). Built in slice `dr-buy-budget`; lands after the allowance slice.
- Extends: [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md) (the flat price above the monthly count
  is replaced by a budget the user picks; the flat path stays only for jobs already held and for an older server).
- Rules: [rule 28](../../rules/28-billing-integrity-and-api-contracts.md), [rule 46](../../rules/46-token-quota-enforcement-and-window-integrity.md),
  [rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md), [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).

## Context

ADR-307 sold one job past the monthly count for one flat price. The owner changed two things: a plan now carries a **money
cap per included job** (what one job may spend), and an extra job is sold as a **budget** the user picks, with the unused
part refunded. A job must also **stop at its cap and still write its report**, never fail because the cap was reached.

## Decision

1. **The cap is a plan column.** `Plan.deepResearchMaxCostMicroUsdPerJob` (`Int?`, CHECK 100000..50000000), edited next to
   jobs per month in the admin plan form, published in the catalogue only with the other Deep research fields
   (`deep_research.public`), and carried in the entitlements projection. Free 2 jobs / $1, Starter 10 / $1, Plus 15 / $1.50,
   Pro 20 / $2, Team 25 / $3, Scale 30 / $5, Unlimited 50 / $10 (the migration seeds only rows still NULL; a trial gets Free's numbers; administrators are open).
2. **The job takes its cap from the allowance decision.** auth-service returns `maxCostMicroUsd` with an admission;
   research-service uses it as the job's `maxCostMicroUsd`. The research bounds row (`research.deepAdmission.*`) is kept as
   the **fallback only**, when auth sends none (an older auth-service, or a plan with no cap).
3. **Buying a budget.** The user picks $1 to $20 (`auth.deepResearchBudgetMinMicroUsd`, `...MaxMicroUsd`; both admin
   settings), the picker starts at their plan's cap, and credit limits the top of the range. Admit takes `budgetMicroUsd`:
   out of range is refused server-side before any claim (`DEEP_RESEARCH_BUDGET_OUT_OF_RANGE`, 400); a budget never takes an
   included slot even when slots remain; the budget is charged from credit at start (reserve and finalize in one call, as
   ADR-307 says: the 15-minute sweeper makes a long hold impossible) and the row stores `budgetMicroUsd` and the margin in
   force (`budgetMarginBps`), frozen at purchase.
4. **Margin.** `auth.deepResearchBudgetMarginBps` (default 1060, 10.6%, 0..5000). No markup setting existed (the "1.106"
   in the brief is the VS Code engine floor, not a price), so this is the one new setting. The job may spend
   `floor(budget * 10000 / (10000 + bps))`; the user keeps paying `min(budget, ceil(spent * (10000 + bps) / 10000))`.
5. **Settlement.** `settle` CONSUME carries `spentMicroUsd`; the unused part (`budget - keep`) is refunded once, through
   `CreditJobRefundService` with the kept part taken from the grant bucket first. RELEASE (no report, cancelled before the
   first search) refunds everything. A replay or a second CONSUME never refunds twice; a later CONSUME with a different
   spend returns the first recorded refund.
6. **Cap reached is a finished job.** The engine already drains, reads the pages it found, writes the report and ends
   COMPLETED when the cost cap stops it; FAILED only when nothing was found. A test pins this (`deep-job-cost-cap.spec.ts`).
7. **Where it is sold.** A "Buy Deep research" card on the billing and plan pages (hands the pick to `/deep-research?budget=`),
   and the same picker (`DeepResearchBudgetPicker`) in the chat gate and the page dialog when the monthly count is used.
   Credit below the smallest budget shows the existing "no credit or monthly limit" refusal with the top-up link.

## Consequences

- Money paths added: hold, spend to cap, refund the remainder, full refund without a report, replay and double click,
  credit 0, out-of-range budget. All have tests (auth `deep-research-budget.spec.ts`, endpoint abuse cases, research
  `deep-admission-budget.spec.ts`, chat client/DTO specs, frontend picker, gate, form and buy-card tests).
- A job already held on the flat price still settles: a null budget on its row keeps the old path.
- The flat price stays, now per plan (`Plan.deepResearchOveragePriceMicroUsd`, NULL = the global
  `auth.deepResearchOveragePriceMicroUsd`; landed with the money matrix). It is the backward-compatible flat price: the
  `NEEDS_CONSENT` quote for older clients, jobs already held, and the "can this user pay anything" check (cheapest of
  the plan's flat price and the smallest budget). It is NOT the picker's minimum or default: the picker range is the
  admin settings `auth.deepResearchBudgetMin/MaxMicroUsd`, its default is the plan's per-job cap. The UI sells the
  budget, not the flat price; the marketing sentence says the listed price and that unspent budget comes back.
- Residual: the margin applies to the spend the engine has booked when the job ends; a spend booked after the report
  (none today) would not be billed.
