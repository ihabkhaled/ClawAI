# ADR-331: A plan's credit and money limit are shares of the price the customer bought

- Status: Accepted
- Date: 2026-12-25

## Context

Credit was the price on sale times the plan's rate, read at each grant, and the money limit was a fixed number per plan.
A price or rate change therefore reached people who had already paid. The owner decided that the limit grows with the
payment, month by month, and that an existing customer keeps what they bought until they pay again.

## Decision

Every published price version keeps three values that never change: the credit share, the limit share (may be empty) and
the plan's monthly price. A user's monthly credit and money limit are those shares of that monthly price. A price or share
change publishes new versions for every term.

## Consequences

- A renewal or a new purchase takes the new values; nothing changes on a release day.
- A version with no limit share keeps the plan's fixed limit.
- A longer term gets the same monthly amounts, without the term discount, one month at a time.

The numbers, and which of them are live, are not kept here: see
[plan allowances](../business/plan-allowances.md#shares-of-the-price-owner-decision-2026-12-25) and
[REQ-PLAN-CREDIT-002](../02-business-product/requirements-register.md#req-plan-credit-002).
