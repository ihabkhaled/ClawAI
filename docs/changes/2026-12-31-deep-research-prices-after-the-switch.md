# 2026-12-31: Deep research public prices follow the price switch

Before: after the price switch the plan cards, teaser and Deep research page would still have promised included runs and
a flat price, and no page named an amount for the new rule or read `auth.deepResearchPricePhase`.

After, today (switch off): nothing visible changes.

After the switch, with no code change:

1. Every surface that shows the Deep research rule (terms, refund policy, Deep research page, teaser, in-app screens)
   also states the smallest and largest amount one report may cost, from the settings, and, while the price phase is
   TRIAL, that these prices are not final.
2. No plan card, teaser or page promises included runs or a flat price; the cost question is answered accordingly.
3. The "option never ran" sentence shows only when an option is priced. Option prices are not listed publicly: which
   options the released search can run is known only at quote time.

13 languages. Deploy auth-service with or before the web app.

Stale when: the price switch ships (the older-rule copy can be removed), or eligibility changes from paid plans only.
