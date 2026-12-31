# 2026-12-30: pricing surfaces say the product is still being tuned

Before: the pricing, Deep research, terms, refund and plan screens stated prices and limits with no word that they may
still change.

After: they carry one notice in 13 languages: neither prices nor limits are final; either may rise or fall, because both depend
on outside services and usage; suggestions are welcome; it is not the Free trial; nothing renews automatically, a paid
plan runs to the end of the paid period and the price is shown at checkout.

Why: owner order, REQ-PRICE-002. Hide it with `auth.billing.pricingStageNotice.enabled`.
Decision: [ADR-342](../13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md).

Deep research cancel and option rule, built but silent until the price switch: cancelling charges what was used and
returns the rest; an option that never ran is returned in full; a finished or partial report charges an option exactly
up to the full-price share and its whole price above it. Both shares come from the admin settings. It shows on the terms,
refund, pricing, home, features and Deep research pages, the buy card and the cancel box. Old texts that the rule
contradicts (included monthly jobs, the flat price, "unused is refunded" without options) are rewritten by the switch
release, not here.

Not carried: `/how-we-read-the-web` (no price or limit), the features hub and feature pages that only mention plans, the
in-app Deep research run screen and the research governance limits card.

Stale when: the owner ends the tuning phase, or the refund policy or terms stop making one of the three repeated promises.
