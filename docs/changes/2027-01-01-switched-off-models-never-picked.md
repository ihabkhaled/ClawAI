# 2027-01-01 - A model switched off on a plan is never used

- **Before:** the admin could switch one model off on a cost-class plan, and nothing refused it. auth-service left the
  row out of the entitlements, and a missing row means "allowed by its class". Automatic routing could pick the model.
- **After:** the model is refused under every provider name: automatic routing and its fallbacks, picture routes, file
  writers, coding agent runs and a pick by hand. The model pickers no longer list it. Bought credit does not open it.
- **Also:** a row that is allowed but not for primary use is now left out of automatic routing.
- **To know:** a model kept as "fallback only" is not used by automatic routing. An open plan (`ALLOW_ALL`) still reads no rows.
- **Not changed:** the price rule, how credit is counted, plans without any model row.

No migration and no new setting. Deploy order does not matter: until auth-service is new, chat-service behaves as before.
Decision: [ADR-350](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md).
