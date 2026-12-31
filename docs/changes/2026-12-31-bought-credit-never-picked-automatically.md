# AUTO no longer uses a model only bought credit opens (2026-12-31)

- What: `creditUnlockedModels` now lists every model open only because of bought credit
  ([ADR-350, amendment of 31 December](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md)).
- Before: a model inside the plan's classes that only bought credit could afford was open to AUTO, agent routes, the
  automatic critic, the fallback writer and platform-paid Highlight picks.
- Now: only a model the user names can spend that credit.
- Unchanged: `auth.billing.modelAffordability.enabled` stays off by default.
- Deploy auth, routing, chat, live, threads and workspace together.
