# ADR-339: A model's first price sets its access class

- Status: Accepted; points 1 and 3 amended by [ADR-344](adr-344-model-access-follows-the-price.md)
- Date: 2026-12-30
- Asked by: the owner ("do it yourself")

## Context

A model's cost class decides which plans may use it. A first price with no class chosen was stored as STANDARD ("Mid"),
so a dear model could be open to plans that stop at STANDARD, and the picker's mark and the gate disagreed.

## Decision

1. A first price takes its class from the price (`costClassForRates`: both zero FREE, under $1 CHEAP, under $6 STANDARD,
   under $40 PREMIUM, else ULTRA). This holds for the admin publish and the provider price sync.
2. An administrator's choice wins. An existing class is never moved by a later price.
3. A per-unit price (picture, audio, video, speech) or a missing token rate stays STANDARD.

## Consequences

- A newly priced cheap model is now open to plans that reach only CHEAP, and a free-priced one to plans with FREE.
- Rows that already have a class are not touched.

## Alternatives

- Raise only, never lower (the old sync rule): kept cheap new models closed to lower plans.
- Refuse a publish without a class: more steps for the administrator for no added safety.
