# Margin Model

**Last reviewed**: 2026-12-25
**Status**: **estimates, not measurements. No business owner has signed these
figures off.** Every number below is arithmetic over the live plan prices and money
limits and a list-price rate card. None of it is derived from production usage, because
production usage of a metered wallet does not exist yet.

---

> **Live prices, not seeds (2026-12-25).** Prices are the active monthly price versions an administrator set on
> 2026-09-15; money limits are the live `monthlyProviderCostCeilingMicroUsd` rows. Credit is 50% of the price (ADR-209).
> The seed catalogue (`plan-catalog.json`) still carries higher prices and only fills a fresh install.
>
> **With `payg.credit.enabled` on, Team and Scale lose money at full use on every term, and every other paid plan loses
> money at full use on a yearly term.** The limits were set for the higher seed prices and were not lowered with them.
> Unsigned: needs an owner decision (lower the limits, raise the prices or accept the risk) before the switch.

## What the platform actually sells

A subscription buys three separable things:

1. **A bounded allowance of paid cloud inference** — the dollars in
   [plan-allowances.md](plan-allowances.md). This has a hard marginal cost.
2. **Unlimited local inference** — Ollama and llama.cpp on hardware the operator or
   the user already owns. Marginal cost to ClawAI: **zero**.
3. **The product** — orchestration modes, compare, judge, workspaces, memory, the
   coding agent, routing. Marginal cost: near zero, amortised engineering.

A fourth line is being added (owner decisions 2026-12-24, [media-pricing.md](media-pricing.md)): filmed video, music and pictures are
sold from credit at the vendor price **plus 20%** (`auth.mediaMarginBps`); voice and the storyboard carry none. Vendors' own search and code
tools are metered and charged per use. The Free plan's one drawn video a month is a platform cost of $0.003 (voice only) to about $0.10 (voice and music), capped at $0.15 (`media.video.freeMaxCostCents`). This
raises margin only on credit actually spent on media; it does not change the worst-case rows below, and video makes users more likely to
spend all their credit.

Only (1) draws down credit. **That is the point of the split**: the expensive
component is bounded and visible, and the free components are not rationed by a
mechanism designed for money.

## Worst case, per plan

The worst case is a user who spends the **whole** credit and the **whole** money limit every month. With credit billing
on, the limit counts only calls the platform pays (free requests, providers not billed in credit), so the two add up.
Both are hard stops before the provider call ([ADR-078](../13-adr/adr-078-payg-connector-credit.md) D6).

| Plan      | Price /mo | Credit (50%) | Money limit | Cost at full use | Margin /mo | Margin % |
| --------- | --------: | -----------: | ----------: | ---------------: | ---------: | -------: |
| Free      |     $0.00 |        $0.00 |       $0.30 |            $0.30 |     −$0.30 |        - |
| Starter   |     $4.00 |        $2.00 |       $1.50 |            $3.50 |      $0.50 |    12.5% |
| Plus      |     $7.00 |        $3.50 |       $3.00 |            $6.50 |      $0.50 |     7.1% |
| Pro       |    $12.00 |        $6.00 |       $5.00 |           $11.00 |      $1.00 |     8.3% |
| Team      |    $20.00 |       $10.00 |      $12.50 |           $22.50 | **−$2.50** |   −12.5% |
| Scale     |    $35.00 |       $17.50 |      $25.00 |           $42.50 | **−$7.50** |   −21.4% |
| Unlimited |   $120.00 |       $60.00 |      $50.00 |          $110.00 |     $10.00 |     8.3% |

With credit billing **off** (the state today) no credit is charged or spent, so the cost is at most the money limit:
margin at full use is 62.5% (Starter), 57.1% (Plus), 58.3% (Pro), 37.5% (Team), 28.6% (Scale) and 58.3% (Unlimited) on
a monthly term, and no paid plan loses money on any term.

**By term** (ADR-135). Credit is granted each month from the MONTHLY price whatever the term, and the limit does not
change, so a longer term pays less for the same cost. Margin per month with credit billing on, at the live discounts of
10, 15 and 20%:

| Plan      | Monthly         | Quarterly        | Semiannual       | Yearly           |
| --------- | --------------- | ---------------- | ---------------- | ---------------- |
| Starter   | $0.50 (12.5%)   | $0.10 (2.8%)     | −$0.10 (−2.9%)   | −$0.30 (−9.4%)   |
| Plus      | $0.50 (7.1%)    | −$0.20 (−3.2%)   | −$0.55 (−9.2%)   | −$0.90 (−16.1%)  |
| Pro       | $1.00 (8.3%)    | −$0.20 (−1.9%)   | −$0.80 (−7.8%)   | −$1.40 (−14.6%)  |
| Team      | −$2.50 (−12.5%) | −$4.50 (−25.0%)  | −$5.50 (−32.4%)  | −$6.50 (−40.6%)  |
| Scale     | −$7.50 (−21.4%) | −$11.00 (−34.9%) | −$12.75 (−42.9%) | −$14.50 (−51.8%) |
| Unlimited | $10.00 (8.3%)   | −$2.00 (−1.9%)   | −$8.00 (−7.8%)   | −$14.00 (−14.6%) |

No discount floor is recorded.

Before payment-gateway fees and before every other cost of running the platform.
**This is gross margin on inference alone, not contribution margin.**

### What is missing from that table

| Cost                                        | Treatment                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Payment-gateway fees (roughly 2.9% + fixed) | **Not modelled here.** They matter most on top-ups; see [topup-pricing.md](topup-pricing.md).          |
| Free-tier cost                              | A **marketing expense**, capped at $0.30 per free account per month.                                   |
| Infrastructure (databases, broker, egress)  | Not per-plan. Real, and outside this document.                                                         |
| Search / research SaaS                      | Metered separately from model inference. Not credit.                                                   |
| Refunds and chargebacks                     | Reduce revenue, not provider cost. See [credit-refund-and-reversal.md](credit-refund-and-reversal.md). |
| Local inference                             | Zero marginal cost, and deliberately unbounded.                                                        |

## The real margin driver: nobody draws the full allowance

At full use the monthly margin runs from −21.4% to 12.5%. **Actual** margin will be higher,
because most users on most plans will not spend their entire allowance every month
— that is how every allowance-based product works.

The consequence for planning is the important part: **the allowance is an upper
bound on our exposure, not a forecast of our cost.** Raising it makes the worst
case worse and the expected case almost unchanged, which is why the migration in
ADR-078 could raise every tier without a business argument about revenue.

Sizing the allowance is therefore a question about the **tail**, not the median:
what fraction of users hit the wall, and does hitting it make them upgrade, top up,
or leave.

## Where credit actually earns

Three distinct margins, and they are easy to conflate:

| Source           | Margin                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| **Subscription** | Revenue minus the cost actually drawn. −21.4% to 12.5% at worst case on a monthly term, higher in practice. |
| **Top-up**       | The price→credit ratio, seeded at 0.60, minus gateway fees. See [topup-pricing.md](topup-pricing.md).       |
| **Unused GRANT** | Swept at the period roll, no rollover. Not "revenue" — it is the worst case not materialising.              |

**Unused GRANT is not breakage income and must not be modelled as such.** No
rollover exists to bound the monthly liability, not to harvest unspent allowance.
`PURCHASED` credit — the money a customer actually paid — never expires, which is
the line that keeps the two apart. See [credit-terms.md](credit-terms.md).

## Rate assumptions

Provider rates come from `ModelCostVersion` rows, seeded by
`ModelCostSeedService` from `constants/model-cost-seed.constants.ts`: **16 models
across OpenAI, Anthropic, Gemini, DeepSeek and Grok**, seeded as
`source: SEED, confidence: ESTIMATED`.

**They are list prices off public price cards.** An operator with a negotiated
contract, committed-use discount or a resale agreement pays something else, and
every margin figure on this page moves with that. The seed only ever fills a gap —
an admin override is never clobbered — so the correct action for an operator is to
enter their real rates, not to trust these.

**Open question Q6**: nobody has reconciled the seeded list prices against a real
month of provider invoices. Until someone does, the cost column above is an
estimate of an estimate.

## What would change these numbers

| Change                                 | Effect                                                                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A provider raises prices               | Worst-case margin falls. The allowance is denominated in **dollars**, so the user's allowance is unaffected — the platform absorbs it. This is the intended direction. |
| A provider cuts prices                 | Worst-case margin rises; users get more tokens for the same allowance, automatically.                                                                                  |
| Raising an allowance                   | Worst case worsens 1:1. Expected case barely moves.                                                                                                                    |
| Lowering an allowance                  | Improves the worst case, and is a **customer-visible reduction** with notice obligations. [rollout-and-notice.md](rollout-and-notice.md)                               |
| Reasoning tokens priced correctly (C1) | **Increases measured cost.** Before C1, reasoning models billed zero on their most expensive component. Margin did not change; the measurement did.                    |
| Metering Ollama Cloud                  | Moves an operator-paid cost onto the user's wallet. Currently unmetered by choice.                                                                                     |

## Sign-off needed

| Question                                                                | Owner          |
| ----------------------------------------------------------------------- | -------------- |
| Is 50% credit plus the current money limits acceptable?                 | **unassigned** |
| Are the seeded list prices close enough to real invoices? (Q6)          | **unassigned** |
| Should the Free tier's $0.30 be treated as CAC, and what is the budget? | **unassigned** |
| What margin floor triggers a repricing, and caps the term discounts?    | **unassigned** |

The evidence that would settle all four is one full billing period of
`credit_ledger_entries`: spend distribution per plan, wall-hit rate, and top-up
conversion. That query belongs in the admin usage dashboard, not in this document.

## Related

- [plan-allowances.md](plan-allowances.md) — the allowance figures
- [topup-pricing.md](topup-pricing.md) — the 0.60 ratio
- [`docs/03-architecture/billing-threat-model.md`](../03-architecture/billing-threat-model.md) — why margin inputs stay private
- [ADR-078](../13-adr/adr-078-payg-connector-credit.md)
