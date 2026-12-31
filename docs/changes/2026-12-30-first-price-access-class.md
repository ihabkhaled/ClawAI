# 2026-12-30: a first price sets the plan-access class

Before: a model's first price was stored as STANDARD ("Mid") unless a class was picked; the price sync only raised it
for dear models. Now the class comes from the price, in both paths ([ADR-339](../13-adr/adr-339-a-first-price-sets-the-access-class.md)).
The admin price dialog of a model with no price shows "From the price" and sends no class unless one is picked.

Effect on access: a new cheap model is open to plans that reach CHEAP. Existing rows keep their class. No rate and no
past charge changes.
