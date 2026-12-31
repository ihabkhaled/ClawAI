# ADR-344: A new model's access follows its price, by admin-set lines

- Status: Accepted (amends [ADR-339](adr-339-a-first-price-sets-the-access-class.md), points 1 and 3)
- Date: 2026-12-30
- Asked by: the owner ("new-model access follows price")

## Context

ADR-339 classed a first token price by fixed lines in code. A picture, video, audio or speech price still took
STANDARD ("Mid") at any amount, and a new model billed from another spelling copied that row's class even when its own
price was far higher. The lines could not be moved without a release (rule 76).

## Decision

1. The lines are routing registry settings (`routing.access*`, group "Access by price"), marked dangerous: a change
   needs a written reason and is in the settings history.
2. Token lines, US dollars per million tokens on the dearer of input and output: STANDARD from 1, PREMIUM from 6,
   ULTRA from 40. Unchanged numbers.
3. Per-unit lines, micro-USD, PREMIUM / ULTRA from: picture 150,000 / 500,000; video second 300,000 / 1,000,000;
   audio second 200 / 1,000; spoken character 150 / 500. Below PREMIUM the class is STANDARD. The defaults match the
   classes the seeded media rows hold (their pictures from $0.167 and video at $0.40 are PREMIUM).
4. A model with both kinds of price takes the dearer class.
5. A model's first row takes the dearer of its price class and the class of the alias or dated-family row it was billed
   from. A class is never lowered by a price.
6. An administrator's picked class still wins, and a model that has a class keeps it.
7. Each lower line must be at or below the one above it; the registry refuses the rest.
8. The picker's price mark reads the same token lines. Seed data keeps its frozen lines in code.

## Consequences

- A very dear picture, video, audio or speech model can no longer be used by a plan that stops at STANDARD.
- Which plans reach a class stays plan data. With the seeded plans, every paid plan includes PREMIUM and ULTRA, so
  "dear" means "paid plans only" until an administrator removes a class from a plan.
- Models that already have a class are not moved.
- A settings administrator (`ADMIN_SETTINGS_MANAGE`) can move the lines, and so which plans a later model reaches. No
  rate and no past charge moves.
- If the settings cannot be read, the defaults above apply.

## Alternatives

- Per-model plan lists for new models: more admin work, and a class set already bounds them.
- Reclassing existing models: would take models from current subscribers; not asked.
