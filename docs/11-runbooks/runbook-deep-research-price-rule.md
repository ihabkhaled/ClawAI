# Runbook: the second Deep research price rule, before and after it is switched on

**Status today (2026-12-30):** the storage, the pure rule, its settings and the old-image guards are in the code. Nothing
uses the rule, and nothing can switch it on. Decision: [ADR-347](../13-adr/adr-347-a-new-deep-research-price-rule-lands-dark-behind-version-fences.md).

## After deploying the storage release

1. Read the auth seed log line `[seed] plan-deep-research-access: switches=... paidOff=...`. `paidOff` names the plans whose
   start switch was seeded off.
2. A plan whose switch is empty (created after the seeder ran) is refused by the new rule. Every paid and custom plan needs
   a value before the switch. The plan form does not ask for it yet.

## Do not

- Do not set `auth.deepResearchGrossMarginBps` while a rollback could reach an image without the key: that image lists an
  unknown stored row with its value.
- Do not start a job of a rule above 1 until a release with the deploy floor (ADR-346) is recorded in production.
- Do not edit `pricePolicyVersion` or a `WALLET` row by hand.
- Do not add a version to `DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES` or `DEEP_IMPLEMENTED_PRICE_POLICIES` without the code
  that prices it.

## Signals

| Signal                                                                                      | Meaning                                 | Do                                                            |
| ------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------- |
| `ClawDeepResearchJobsWaitForNewerImage`, gauge `claw_research_deep_jobs_unknown_price_rule` | jobs of a rule this image does not have | deploy the newer release again                                |
| 409 `DEEP_RESEARCH_PRICE_POLICY_UNKNOWN` or `_MISMATCH` in auth logs                        | money was left untouched                | check that auth and research run the same release             |
| 503 with the same code on a report write-back                                               | the writer keeps the report             | deploy the newer release again                                |
| `THE OLDER IMAGE CANNOT READ` from the deployer                                             | a rollback crossed the new enum values  | [storage rollback](runbook-deep-research-storage-rollback.md) |

## Known gaps

- Deleting a finished job that is not yet settled wipes its report, so it is returned instead of charged.
- A charge row is deleted with its job. How long money records must outlive a report is not decided in code.
- Deleting a user removes their admission rows, so settling that user's open job answers "unknown request".
- The three new `research_jobs` indexes block writes while they build.
