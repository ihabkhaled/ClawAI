# Credit a user bought opens the models it can pay for (2026-12-30)

- What: the model affordability rule adds unspent bought credit to the plan's monthly credit
  ([ADR-350, amendment](../13-adr/adr-350-a-plan-shows-the-models-its-credit-can-afford.md)).
- Before: bought credit was ignored, a cost-class plan could never reach a model above its classes, and an unread price
  list hid nothing.
- Now: enough bought credit opens the model in the picker and on the server, spending it hides the model again, and
  unknown prices or an unreadable wallet refuse.
- Unchanged: the switch `auth.billing.modelAffordability.enabled` is off by default, and while it is off nothing differs.
- Next: read the preview per plan, then decide whether to turn the switch on.
