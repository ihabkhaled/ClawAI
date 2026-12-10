# GPT-6 cache-write rate (routing cost seed v21)

## Files

All under `apps/claw-routing-service/src/modules/router-models/`:

- `constants/model-cost-seed-corrections.constants.ts` (`MODEL_COST_CACHE_WRITE_FILLS_V21`)
- `constants/model-cost-seed.constants.ts` (seed v21)
- `repositories/model-cost-seed.repository.ts` (`fillMissingCacheWriteRates`)
- `services/model-cost-seed.service.ts`
- `types/model-cost-seed.types.ts` (`ModelCostSeedCacheWriteFill`)
- `__tests__/model-cost-seed-cache-write-fill.spec.ts` (new), `__tests__/model-cost-seed.spec.ts`

Docs: `apps/claw-routing-service/CLAUDE.md`, `docs/04-backend/service-guide-routing.md`.

## Before

Seven active direct `OPENAI` rows in production (`ADMIN_OVERRIDE`, version 2, read 2026-12-10) had no
cache-write rate, so a cache write was billed at the input rate. OpenAI charges 1.25 times input.

The price seed could not correct them: it supersedes only a row whose source is `SEED`.

## Change

Seed v21 adds a list of cache-write rates that may be added to any active price, an administrator override
included, when both are true:

- the row's cache-write rate is empty (a stored value, zero included, is never replaced);
- the row's input rate still equals the one the new rate was derived from.

It appends a new version that copies the active row (input, output, cached and long-prompt rates, cost class,
source, override flag, notes) and sets only the cache-write rate. The old version is retired, not edited.
`routing.model_cost.published` is sent for each, so auth-service drops its cached rate.

The override protection of the ordinary seed and of the provider sync is unchanged.

## Now

Micro-USD per million tokens. Source: the 30-minute cache-write column of
https://developers.openai.com/api/docs/pricing (Standard tier), read 2026-12-10.

| Model (`OPENAI`) | Input      | Cache write before | Cache write now |
| ---------------- | ---------- | ------------------ | --------------- |
| gpt-6-astra      | 10,000,000 | empty              | 12,500,000      |
| gpt-6-sol        | 2,000,000  | empty              | 2,500,000       |
| gpt-6-luna       | 100,000    | empty              | 125,000         |
| gpt-6.1-sol      | 2,000,000  | empty              | 2,500,000       |
| gpt-6.1-terra    | 1,000,000  | empty              | 1,250,000       |
| gpt-6.2-sol      | 2,000,000  | empty              | 2,500,000       |
| gpt-6.2-astra    | 8,000,000  | empty              | 10,000,000      |

Over 272,000 prompt tokens, settlement steps the write rate up with the input rate (twice), which matches the
long-context write column on the same page.

Applied when routing-service next boots. Not yet verified in production.

## Why

A cache write billed at the input rate charges the user 20% less than OpenAI charges us for those tokens.
