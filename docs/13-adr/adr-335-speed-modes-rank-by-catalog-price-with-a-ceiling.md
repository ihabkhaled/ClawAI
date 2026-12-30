# ADR-335: Speed modes rank by the price catalog, with a ceiling on Thorough

**Status:** Accepted, 2026-12-29 (written 2026-12-30, after the code)

## Context

The owner asked for speed to be real: Fast picks quicker, cheaper models and Thorough stronger, slower ones, and
neither overrides a model the user picked.

## Decision

With no model picked, the two speed modes rank the eligible deployments by modality fit, then published output price
(cheapest first for Fast, dearest first for Thorough), then model id.

- Models that cannot answer a chat turn and models with no price are left out.
- Thorough drops models above `routing.speedThoroughMaxOutputUsdPerMillion` (default 75).
- The list alternates providers, so a fallback does not repeat the provider that just failed.

## Consequences

- Price stands in for speed and strength. No latency or quality measurement is used.
- An unpriced model is never picked by a speed mode.

Details: [routing engine](../03-architecture/routing-engine.md), [routing service guide](../04-backend/service-guide-routing.md).
