# Deep research: a second price policy, built and not in use

Date: 2026-12-30. Evidence: [QA record](../qa-evidence/2026-12-30-deep-research-second-price-policy.md).

Before: one utility file held the only price formula, and one function mixed "may this plan start" with the monthly
included count, so a paid plan with 0 included jobs read as switched off.
After: a second policy exists beside it as pure functions: the cap, the charge, a price for each option, and three separate
answers (who may start, how it is paid, which money limit stops it). No route, setting or stored row uses it.
Why: money rules are easier to prove before anything calls them.
Money: no price, limit, charge or refund changed. Every job still follows ADR-311.
Stale when: a route or a settlement calls the new functions. Then update the
[service guide](../04-backend/service-guide-auth.md#deep-research-second-price-policy-2026-12-30-not-in-use).
