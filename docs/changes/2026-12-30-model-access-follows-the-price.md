# A new model's plan access follows its price

Date: 2026-12-30. Decision: [ADR-344](../13-adr/adr-344-model-access-follows-the-price.md).

- **Before:** token prices were classed by fixed lines; any picture, video, audio or speech price was "Mid".
- **After:** all first prices are classed by their amount; the eleven lines are admin settings; a first row is never
  classed below the alias row it was billed from.
- **Unchanged:** models that already have a class, every rate, every past charge, which classes each plan includes.
- **Admins:** pick a class in the price dialog to override one model, or move a line in routing settings.
- **Deploy:** routing-service and frontend. No migration; the settings are seeded on boot.
