# Production price corrections (2026-11-30, routing model-cost seed v20)

Source of "before": a read-only dump of production `model_cost_versions` taken 2026-11-30 (633 rows, 621 active:
594 seeded, 27 administrator overrides, no provider-synced row). Source of "after": each provider's own public
price page, read 2026-11-30; the URL is on every row. All figures are US dollars per million tokens. A tier reads
`over <size>: input / output / cached input` and applies to the whole request, output included, once the whole
prompt (fresh, cached, cache-written and audio tokens) is over the size.

**Nothing here is applied by hand.** The seed `model-cost-list-prices-2026-v20` applies exactly these rows when
routing-service boots. It replaces a row only while that row is still a seeded list price: an administrator
override or a synced price is never touched, and the new version never gets a lower cost class. The code is
`apps/claw-routing-service/src/modules/router-models/constants/model-cost-seed-corrections.constants.ts`.

## Summary

| What                                                     | Rows                                                     |
| -------------------------------------------------------- | -------------------------------------------------------- |
| Seeded rows replaced by a new version                    | 117 (21 direct provider, 96 OpenRouter)                  |
| New rows for models that billed at another model's price | 3                                                        |
| Rows that gain a long-prompt tier (new rows included)    | 65                                                       |
| OpenRouter rows whose base input or output price changes | 34 (14 only up, 17 only down, 3 one of each or one side) |
| Cost classes changed                                     | 0                                                        |
| Administrator override rows changed                      | 0                                                        |

## New rows: models billed at another model's price

routing-service prices an unknown model on a direct provider at that provider's **dearest** row
(`providerFallbackSnapshot`). These have an official price and no row. The class is the stand-in's, so no plan
gains or loses the model; lower it in Admin, Model Prices if you want a lower plan to use it.

| Provider  | Model                                | Class   | Before (stand-in)                             | After (input / output / cached)                                         | Source                                                   |
| --------- | ------------------------------------ | ------- | --------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------- |
| GEMINI    | `gemini-3.1-pro-preview-customtools` | PREMIUM | gemini-3-pro-image(-preview): in $2, out $120 | $2 / $12 / $0.2; over 200k: $4 / $18 / $0.4                             | https://ai.google.dev/gemini-api/docs/pricing            |
| ANTHROPIC | `claude-sonnet-5-5`                  | ULTRA   | claude-opus-4: in $15, out $75                | $2 / $10 / $0.1, cache write $2.5                                       | https://platform.claude.com/docs/en/about-claude/pricing |
| ANTHROPIC | `claude-haiku-5-5`                   | ULTRA   | claude-opus-4: in $15, out $75                | $0.1 / $0.5 / $0.01, cache write $0.125; over 100k: $0.5 / $2.5 / $0.05 | https://platform.claude.com/docs/en/about-claude/pricing |

## Also fixed in code: the `models/gemini-4-*` administrator rows were never used

auth-service strips `models/` from a model id before it asks for a price. The administrator rows are keyed
`GEMINI:models/gemini-4-argon` (and `carbon`, `neon`, `hydrogen`, `gemini-decision-1`), so every reservation
missed them and settled at the dearest Gemini row, $2 in / $120 out. routing-service now also looks under the
decorated id, after the exact, normalised and dated-family lookups. The rows themselves are unchanged.

| Model asked for     | Before (billed) | After (the administrator's own row) | Official on 2026-12-01  |
| ------------------- | --------------- | ----------------------------------- | ----------------------- |
| `gemini-4-argon`    | $2 / $120       | $2 / $10                            | $4 / $20 / cached $0.20 |
| `gemini-4-carbon`   | $2 / $120       | $2 / $10                            | $4 / $20 / cached $0.20 |
| `gemini-4-neon`     | $2 / $120       | $3 / $15                            | $3 / $15                |
| `gemini-4-hydrogen` | $2 / $120       | $1.50 / $7.50                       | $1.50 / $7.50           |
| `gemini-decision-1` | $2 / $120       | $0.10 / $0                          | $0.10 input, no output  |

**Before or right after this deploy:** set argon and carbon to $4 / $20 / $0.20 in Admin, Model Prices.
Google doubled them from 2026-12-01 (https://ai.google.dev/gemini-api/docs/pricing). With this fix their
administrator rows take effect, so leaving them would bill half the official price.

## Corrections: direct providers

| Provider | Model                            | Class (kept) | Before                             | After                                             | Source                                         |
| -------- | -------------------------------- | ------------ | ---------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| GEMINI   | `gemini-2.5-flash-lite`          | CHEAP        | cached audio -                     | cached audio $0.03                                | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3.1-flash-lite`          | STANDARD     | cached audio -                     | cached audio $0.05                                | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3-flash-preview`         | STANDARD     | cached audio -                     | cached audio $0.1                                 | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3.1-pro-preview`         | PREMIUM      | no long-prompt tier                | over 200k: $4 / $18 / $0.4                        | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3.1-flash-image`         | STANDARD     | in $0.3                            | in $0.5                                           | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3.1-flash-image-preview` | STANDARD     | in $0.3                            | in $0.5                                           | https://ai.google.dev/gemini-api/docs/pricing  |
| GEMINI   | `gemini-3.1-flash-lite-image`    | STANDARD     | in $0.3                            | in $0.25                                          | https://ai.google.dev/gemini-api/docs/pricing  |
| OPENAI   | `gpt-5.4`                        | PREMIUM      | no long-prompt tier                | over 272k: $5 / $22.5 / $0.5                      | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.4-pro`                    | ULTRA        | no long-prompt tier                | over 272k: $60 / $270 / -                         | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.5`                        | PREMIUM      | no long-prompt tier                | over 272k: $10 / $45 / $1                         | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.5-pro`                    | ULTRA        | no long-prompt tier                | over 272k: $60 / $270 / -                         | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.6-sol`                    | PREMIUM      | cache write -; no long-prompt tier | cache write $5; over 272k: $8 / $30 / $0.8        | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.6-terra`                  | PREMIUM      | cache write -; no long-prompt tier | cache write $2.5; over 272k: $4 / $18 / $0.4      | https://developers.openai.com/api/docs/pricing |
| OPENAI   | `gpt-5.6-luna`                   | STANDARD     | cache write -; no long-prompt tier | cache write $0.25; over 272k: $0.4 / $1.8 / $0.04 | https://developers.openai.com/api/docs/pricing |
| GROK     | `grok-4.20-0309-non-reasoning`   | STANDARD     | no long-prompt tier                | over 200k: $2.5 / $5 / $0.4                       | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.20-0309-reasoning`       | STANDARD     | no long-prompt tier                | over 200k: $2.5 / $5 / $0.4                       | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.20-multi-agent-0309`     | STANDARD     | no long-prompt tier                | over 200k: $2.5 / $5 / $0.4                       | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.3`                       | STANDARD     | no long-prompt tier                | over 200k: $2.5 / $5 / $0.4                       | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.5`                       | PREMIUM      | no long-prompt tier                | over 200k: $4 / $12 / $0.6                        | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.6`                       | PREMIUM      | no long-prompt tier                | over 200k: $4 / $12 / $1                          | https://docs.x.ai/docs/models                  |
| GROK     | `grok-4.7`                       | PREMIUM      | no long-prompt tier                | over 200k: $4 / $12 / $1                          | https://docs.x.ai/docs/models                  |

## Corrections: OpenRouter

Source for every row below: https://openrouter.ai/api/v1/models, `pricing` of that exact id. A cached price
the list no longer publishes is kept, except where it would sit above the new input price (then it is
cleared, so cached tokens bill at input). A cache-write difference of one micro-dollar (rounding) is ignored.

| Provider   | Model                                       | Class (kept) | Before                                  | After                                                                                | Source                              |
| ---------- | ------------------------------------------- | ------------ | --------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------- |
| OPENROUTER | `anthracite-org/magnum-v4-72b`              | STANDARD     | cached -                                | cached $2.5                                                                          | https://openrouter.ai/api/v1/models |
| OPENROUTER | `anthropic/claude-sonnet-4.5`               | PREMIUM      | no long-prompt tier                     | over 200k: $6 / $22.5 / $0.6                                                         | https://openrouter.ai/api/v1/models |
| OPENROUTER | `bytedance-seed/seed-2.0-lite`              | STANDARD     | no long-prompt tier                     | over 128k: $0.5 / $4 / -                                                             | https://openrouter.ai/api/v1/models |
| OPENROUTER | `bytedance-seed/seed-2.0-mini`              | CHEAP        | no long-prompt tier                     | over 128k: $0.2 / $0.8 / -                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-chat-v3-0324`            | STANDARD     | in $0.29; out $1.14                     | in $0.25; out $1                                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-r1-0528`                 | STANDARD     | out $2.15                               | out $2.18                                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-v4-flash`                | CHEAP        | in $0.091; out $0.182; cached $0.0182   | in $0.09; out $0.18; cached $0.018                                                   | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-v4-flash-0731`           | CHEAP        | in $0.119; out $0.238; cached $0.0238   | in $0.0456; out $0.27; cached $0.035                                                 | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-v4-pro`                  | STANDARD     | in $1.6; out $3.2; cached $0.135        | in $0.78937; out $1.5687; cached $0.2                                                | https://openrouter.ai/api/v1/models |
| OPENROUTER | `deepseek/deepseek-v4.1-flash`              | CHEAP        | in $0.045; out $0.5; cached $0.006      | in $0.051; out $0.567; cached $0.018                                                 | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-2.5-flash`                   | STANDARD     | audio in -; cached audio -              | audio in $1; cached audio $0.1                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-2.5-flash-lite`              | CHEAP        | audio in -; cached audio -              | audio in $0.3; cached audio $0.03                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-2.5-pro`                     | PREMIUM      | no long-prompt tier                     | over 200k: $2.5 / $15 / $0.25                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-2.5-pro-preview`             | PREMIUM      | no long-prompt tier                     | over 200k: $2.5 / $15 / $0.25                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3-flash-preview`             | STANDARD     | audio in -; cached audio -              | audio in $1; cached audio $0.1                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3-flash-preview:batch`       | STANDARD     | audio in -                              | audio in $0.5                                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-flash-lite`              | STANDARD     | audio in -; cached audio -              | audio in $0.5; cached audio $0.05                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-flash-lite-preview`      | STANDARD     | audio in -; cached audio -              | audio in $0.5; cached audio $0.05                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-flash-lite:batch`        | CHEAP        | audio in -; cached audio -              | audio in $0.25; cached audio $0.025                                                  | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-pro-preview`             | PREMIUM      | no long-prompt tier                     | over 200k: $4 / $18 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-pro-preview-customtools` | PREMIUM      | no long-prompt tier                     | over 200k: $4 / $18 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.1-pro-preview:batch`       | PREMIUM      | no long-prompt tier                     | over 200k: $2 / $9 / -                                                               | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.5-flash`                   | PREMIUM      | audio in -; cached audio -              | audio in $3; cached audio $0.3                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemini-3.5-flash:batch`             | STANDARD     | audio in -; cached audio -              | audio in $1.5; cached audio $0.15                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemma-3-27b-it`                     | CHEAP        | out $0.35                               | out $0.16                                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemma-3-4b-it`                      | CHEAP        | in $0.05; out $0.1; cached -            | in $0.04; out $0.05; cached $0.02                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `google/gemma-4-26b-a4b-it`                 | CHEAP        | in $0.0675; out $0.225; cached $0.0375  | in $0.09; out $0.3; cached $0.05                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `gryphe/mythomax-l2-13b`                    | CHEAP        | in $0.08; out $0.11; cached -           | in $0.3; out $0.5; cached $0.2                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `mancer/weaver`                             | CHEAP        | in $0.4; out $0.75; cached -            | in $0.3; out $0.5; cached $0.3                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `meta-llama/llama-3.1-70b-instruct`         | CHEAP        | in $0.4; out $0.4                       | in $0.72; out $0.72                                                                  | https://openrouter.ai/api/v1/models |
| OPENROUTER | `meta-llama/llama-3.3-70b-instruct`         | CHEAP        | in $0.1; out $0.32; cached -            | in $0.59; out $0.79; cached $0.295                                                   | https://openrouter.ai/api/v1/models |
| OPENROUTER | `meta-llama/llama-4-maverick`               | CHEAP        | in $0.1875; out $0.6525; cached $0.05   | in $0.35; out $1; cached $0.17                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `minimax/minimax-m2.5`                      | STANDARD     | cached $0.03                            | cached $0.06                                                                         | https://openrouter.ai/api/v1/models |
| OPENROUTER | `minimax/minimax-m2.7`                      | STANDARD     | in $0.3; out $1.2                       | in $0.6; out $1.8                                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `moonshotai/kimi-k2.5`                      | STANDARD     | in $0.5; out $2.5                       | in $0.6; out $3                                                                      | https://openrouter.ai/api/v1/models |
| OPENROUTER | `moonshotai/kimi-k2.7-code`                 | STANDARD     | in $0.6                                 | in $0.63                                                                             | https://openrouter.ai/api/v1/models |
| OPENROUTER | `nvidia/nemotron-3-super-120b-a12b`         | STANDARD     | in $0.3; out $2.4; cached $0.15         | in $0.075; out $0.4; cached -                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `nvidia/nemotron-3-ultra-550b-a55b`         | STANDARD     | in $0.6; out $2.4; cached $0.12         | in $0.5; out $2.15; cached $0.1                                                      | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.4`                            | PREMIUM      | no long-prompt tier                     | over 272k: $5 / $22.5 / $0.5                                                         | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.4-pro`                        | ULTRA        | no long-prompt tier                     | over 272k: $60 / $270 / -                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.5`                            | PREMIUM      | no long-prompt tier                     | over 272k: $10 / $45 / $1                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.5-pro`                        | ULTRA        | no long-prompt tier                     | over 272k: $60 / $270 / -                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-luna`                       | STANDARD     | no long-prompt tier                     | over 272k: $0.4 / $1.8 / $0.04                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-luna-pro`                   | STANDARD     | no long-prompt tier                     | over 272k: $0.4 / $1.8 / $0.04                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-luna-pro:batch`             | CHEAP        | no long-prompt tier                     | over 272k: $0.2 / $0.9 / $0.02                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-luna:batch`                 | CHEAP        | no long-prompt tier                     | over 272k: $0.2 / $0.9 / $0.02                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-sol`                        | PREMIUM      | no long-prompt tier                     | over 272k: $8 / $30 / $0.8                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-sol-pro`                    | PREMIUM      | no long-prompt tier                     | over 272k: $8 / $30 / $0.8                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-sol-pro:batch`              | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $15 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-sol:batch`                  | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $15 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-terra`                      | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $18 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-terra-pro`                  | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $18 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-terra-pro:batch`            | PREMIUM      | no long-prompt tier                     | over 272k: $2 / $9 / $0.2                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-5.6-terra:batch`                | PREMIUM      | no long-prompt tier                     | over 272k: $2 / $9 / $0.2                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-luna`                         | CHEAP        | no long-prompt tier                     | over 272k: $0.2 / $0.75 / $0.02                                                      | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-luna-pro`                     | CHEAP        | no long-prompt tier                     | over 272k: $0.2 / $0.75 / $0.02                                                      | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-luna-pro:batch`               | CHEAP        | no long-prompt tier                     | over 272k: $0.1 / $0.375 / $0.01                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-luna:batch`                   | CHEAP        | no long-prompt tier                     | over 272k: $0.1 / $0.375 / $0.01                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-sol`                          | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $15 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-sol-pro`                      | PREMIUM      | no long-prompt tier                     | over 272k: $4 / $15 / $0.4                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-sol-pro:batch`                | STANDARD     | no long-prompt tier                     | over 272k: $2 / $7.5 / $0.2                                                          | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-6-sol:batch`                    | STANDARD     | no long-prompt tier                     | over 272k: $2 / $7.5 / $0.2                                                          | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-audio`                          | PREMIUM      | audio in -                              | audio in $32                                                                         | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-oss-120b`                       | CHEAP        | in $0.15; out $0.6; cached $0.075       | in $0.05; out $0.25; cached $0.05                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `openai/gpt-oss-20b`                        | CHEAP        | in $0.018; out $0.09; cached $0.009     | in $0.075; out $0.3; cached $0.0375                                                  | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen-plus`                            | CHEAP        | no long-prompt tier                     | over 256k: $0.78 / $2.34 / $0.156                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3-235b-a22b-2507`                 | CHEAP        | in $0.09; out $0.55; cached -           | in $0.14; out $0.8; cached $0.05                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3-coder-flash`                    | CHEAP        | no long-prompt tier                     | over 32k: $0.325 / $1.625 / $0.065 (second level not stored: over 128k $0.52 / $2.6) | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3-next-80b-a3b-instruct`          | STANDARD     | in $0.09; cached -                      | in $0.1; cached $0.07                                                                | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.5-9b`                           | CHEAP        | in $0.17; out $0.25; cached -           | in $0.085; out $0.125; cached $0.0765                                                | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.5-plus-02-15`                   | STANDARD     | no long-prompt tier                     | over 256k: $0.325 / $1.95 / -                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.5-plus-20260420`                | STANDARD     | no long-prompt tier                     | over 256k: $0.375 / $2.25 / -                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.6-35b-a3b`                      | CHEAP        | out $0.9; cached $0.025                 | out $0.89; cached $0.035                                                             | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.6-flash`                        | STANDARD     | no long-prompt tier                     | over 256k: $0.75 / $3 / -                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.6-plus`                         | STANDARD     | no long-prompt tier                     | over 256k: $1.3 / $3.9 / -                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.7-flash`                        | CHEAP        | no long-prompt tier                     | over 32k: $0.1 / $0.4 / $0.02 (second level not stored: over 256k $0.2 / $0.8)       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.7-plus`                         | STANDARD     | no long-prompt tier                     | over 256k: $0.96 / $3.84 / $0.192                                                    | https://openrouter.ai/api/v1/models |
| OPENROUTER | `qwen/qwen3.8-27b`                          | STANDARD     | in $0.15; out $1.875; cached $0.0375    | in $0.06; out $1.96; cached $0.059                                                   | https://openrouter.ai/api/v1/models |
| OPENROUTER | `sakana/fugu-ultra`                         | PREMIUM      | no long-prompt tier                     | over 272k: $10 / $45 / $1                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `sakana/fugu-ultra-v2`                      | PREMIUM      | no long-prompt tier                     | over 272k: $10 / $45 / $1                                                            | https://openrouter.ai/api/v1/models |
| OPENROUTER | `undi95/remm-slerp-l2-13b`                  | CHEAP        | in $0.35; out $0.65; cached -           | in $0.3; out $0.5; cached $0.2                                                       | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.20`                            | STANDARD     | no long-prompt tier                     | over 200k: $2.5 / $5 / $0.4                                                          | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.3`                             | STANDARD     | no long-prompt tier                     | over 200k: $2.5 / $5 / $0.4                                                          | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.3:batch`                       | STANDARD     | no long-prompt tier                     | over 200k: $2 / $4 / $0.32                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.5`                             | PREMIUM      | no long-prompt tier                     | over 200k: $4 / $12 / $0.6                                                           | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.6`                             | PREMIUM      | no long-prompt tier                     | over 200k: $4 / $12 / $1                                                             | https://openrouter.ai/api/v1/models |
| OPENROUTER | `x-ai/grok-4.7`                             | PREMIUM      | no long-prompt tier                     | over 200k: $4 / $12 / $1                                                             | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-4.5-air`                          | CHEAP        | in $0.13; out $0.85; cached $0.025      | in $0.2; out $1.1; cached $0.03                                                      | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-4.6v`                             | CHEAP        | cached $0.055                           | cached $0.05                                                                         | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-4.7`                              | STANDARD     | in $0.54; out $1.98; cached $0.099      | in $0.4; out $1.75; cached $0.08                                                     | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3`                              | STANDARD     | in $0.104; out $2.769; cached $0.099    | in $0.0699; out $1.4; cached $0.0689                                                 | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3-flash`                        | CHEAP        | in $0.0197; out $0.1324; cached $0.0197 | in $0.0356; out $0.0815; cached $0.03                                                | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3-flash:batch`                  | CHEAP        | in $0.05; out $0.18; cached $0.01       | in $0.023; out $0.068; cached $0.009                                                 | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3-flashx`                       | STANDARD     | cached $0.09                            | cached $0.075                                                                        | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3-prime`                        | PREMIUM      | in $2.8; out $8.8; cached $0.56         | in $1.68; out $5.28; cached $0.336                                                   | https://openrouter.ai/api/v1/models |
| OPENROUTER | `z-ai/glm-5.3:batch`                        | STANDARD     | in $0.45; out $2; cached $0.1           | in $0.28; out $1.249; cached $0.061                                                  | https://openrouter.ai/api/v1/models |

## Not changed by the seed: administrator overrides that differ from the official price

The seed never touches these. Each needs an owner decision in Admin, Model Prices.

| Row                                                                                 | Stored (input / output / cached), class | Official                                          | Source                                                   | Why it matters                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| `ANTHROPIC:claude-fable-5`                                                          | $15 / $75 / $1.50, ULTRA                | $10 / $50 / $1, cache write $12.50                | https://platform.claude.com/docs/en/about-claude/pricing | These are `claude-opus-4`'s figures, the old stand-in |
| `ANTHROPIC:claude-fable-5-1`                                                        | $10 / $50 / none, STANDARD              | $10 / $50 / $0.25, cache write $12.50             | same                                                     | STANDARD opens a $50 model to Free and Starter        |
| `ANTHROPIC:claude-fable-5-2`                                                        | $8 / $40 / $0.20, PREMIUM               | same, cache write $10; ULTRA by the $40 band      | same                                                     | Cache writes bill at input                            |
| `OPENAI:gpt-6-astra`                                                                | $10 / $50 / none                        | cached $1; over 272k $20 / $75 / $2               | https://developers.openai.com/api/docs/pricing           | Cached tokens bill at full input; no tier             |
| `OPENAI:gpt-6-sol`                                                                  | $2 / $10 / $0.10                        | cached $0.20; over 272k $4 / $15 / $0.40          | same                                                     | Cached input is under-billed by half                  |
| `OPENAI:gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6-luna` | base prices match                       | each has an over-272k tier                        | same                                                     | No tier; `gpt-6.2-sol` is STANDARD at $10 output      |
| `GEMINI:models/gemini-4-argon`, `-carbon`                                           | $2 / $10 / $0.10 (argon STANDARD)       | $4 / $20 / $0.20 from 2026-12-01                  | https://ai.google.dev/gemini-api/docs/pricing            | Half price from 2026-12-01                            |
| `OPENROUTER:openai/gpt-6-astra`, `-pro`                                             | $10 / $50, STANDARD                     | cached $1; over 272k $20 / $75                    | https://openrouter.ai/api/v1/models                      | **STANDARD opens a $50 model to Free and Starter**    |
| `OPENROUTER:openai/gpt-6-astra:batch`, `-pro:batch`                                 | $10 / $50, STANDARD                     | $5 / $25 / $0.50                                  | same                                                     | Class as above (auth bills `:batch` at the base id)   |
| `OPENROUTER:~openai/gpt-astra-latest`, `~anthropic/claude-fable-latest`             | $10 / $50, STANDARD                     | $8 / $40, cached $0.40 and $0.20                  | same                                                     | Floating alias, class as above                        |
| `OPENROUTER:anthropic/claude-fable-5`, `-5.1` (and `:batch`)                        | $10 / $50, STANDARD                     | same base; cached $1 and $0.25; `:batch` $5 / $25 | same                                                     | **STANDARD opens a $50 model to Free and Starter**    |
| `OPENROUTER:anthropic/claude-fable-5.2:batch`                                       | $8 / $40 / $0.20, PREMIUM               | $4 / $20 / $0.10                                  | same                                                     | Over-priced listing row                               |

## Applied by hand after the v1.261.0 deploy (2026-11-30, owner decision)

21 administrator rows were published through `POST /router-models/costs` and read back from the database. Figures
are the providers' public lists (OpenAI pricing page and OpenRouter `/api/v1/models`, read 2026-11-30).

- **Anthropic:** `claude-fable-5` to $10 / $50 / $1, cache write $12.50; `claude-fable-5-1` cached $0.25, cache write
  $12.50, STANDARD to ULTRA; `claude-fable-5-2` cache write $10, class left PREMIUM so no plan loses it.
- **OpenAI:** cached input for `gpt-6-astra` ($1) and `gpt-6-sol` ($0.20); the over-272k tier on `gpt-6-astra`,
  `gpt-6-sol`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-6.2-astra` and `gpt-6-luna`.
- **OpenRouter:** the Astra and Fable rows stored at $50 under STANDARD are now ULTRA, with official cached, batch,
  alias and tier rates. ULTRA is on Pro and higher, so Free, Starter and Plus no longer get them, the same as the
  direct `gpt-6-astra` and `claude-fable-5` rows. `claude-fable-5.2:batch` is $4 / $20 / $0.10, still PREMIUM.
- **Still open:** `models/gemini-4-argon` and `-carbon` move to $4 / $20 / $0.20 on 2026-12-01, not before.

## Not changed: media models whose class is below their token-price band

Their token rates are the **media** rates from the card (image or audio output tokens), so the price is right.
The class is left alone on purpose: the plan's cost classes filter the image, video and speech candidates
(chat-service `MediaCatalogManager`), so raising it would take those tools away from Free and Starter.
Owner decision: `gemini-2.5-flash-image`, `gemini-3.1-flash-image`, `gemini-3.1-flash-image-preview`,
`gemini-3.1-flash-lite-image`, `gemini-nano-banana-2.1`, `gemini-3-pro-image`, `gemini-3-pro-image-preview`,
`nano-banana-pro-preview`, `gemini-2.5-flash-preview-tts`, `gemini-2.5-pro-preview-tts`,
`gemini-3.1-flash-tts-preview`, `gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts`,
`OPENAI:gpt-image-1-mini`, `OPENAI:gpt-4o-mini-tts`.

## Not changed: no official price, or the official figure cannot be used

| Rows                                                                                                                       | Reason                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HUGGINGFACE` (85), `NVIDIANIM` (56)                                                                                       | Neither publishes a per-token price for these routes; they stay estimates                                                                                                                  |
| `GROQ` (4)                                                                                                                 | No readable official price page (see the 2026-10-30 ledger)                                                                                                                                |
| `AI_HORDE` (4)                                                                                                             | Free to the platform, priced 0                                                                                                                                                             |
| `DEEPSEEK:deepseek-chat`, `deepseek-reasoner`                                                                              | https://api-docs.deepseek.com/quick_start/pricing lists neither name                                                                                                                       |
| `COHERE`, `MISTRAL`, `TOGETHER`, `FIREWORKS`, `DEEPINFRA`, `SAMBANOVA`, `CLOUDFLARE`, `PERPLEXITY`, `ZAI`, `MOONSHOT` (10) | Not re-read in this pass                                                                                                                                                                   |
| `GROK:grok-4`, `grok-3-mini`, `grok-build-0.1`, `grok-imagine-image-quality`                                               | Not on https://docs.x.ai/docs/models today                                                                                                                                                 |
| `GROK:grok-imagine-image-2.0`, `grok-imagine-video*`                                                                       | The page prices by quality and resolution and image-service pins neither; the stored figure is the lowest tier. At 720p video is $0.07/s against the stored $0.05 for `grok-imagine-video` |
| `OPENAI:gpt-image-*` input                                                                                                 | The card has a text input and a dearer image input price; one column stores the text one                                                                                                   |
| `OPENAI:gpt-5.6-sol`                                                                                                       | The card says its price is promotional until 2026-11-30 and names no later figure: re-check on 2026-12-01                                                                                  |
| `GEMINI:gemini-2.5-pro`, `gemini-2.5-flash`                                                                                | From 2026-12-01 billed as 3.8 Flash and 3.5 Flash-Lite; the rows already say so                                                                                                            |
| `GEMINI:gemini-3.6-flash`, `gemini-3.8-flash`                                                                              | Seeded at the 2027 price on purpose (half price until 2026-12-31)                                                                                                                          |
| `OPENROUTER:deepseek/deepseek-v4-pro-0813`                                                                                 | Listed input is under 1/40 of output: implausible by the ledger's own rule                                                                                                                 |
| `OPENROUTER:tencent/hy3`, `tencent/hy4-preview`                                                                            | The price changes by UTC hour                                                                                                                                                              |
| `OPENROUTER:mistralai/voxtral-small-24b-2507` audio                                                                        | Listed at $100 per million audio tokens against $0.10 text: not usable                                                                                                                     |
| `OPENROUTER:openai/gpt-audio` audio **output**                                                                             | $64 per million, and there is no audio-output column; chat asks OpenRouter for text only, so output stays $10                                                                              |

| OpenRouter, 38 rows no longer on the list | `bytedance-seed/seed-1.6`, `bytedance-seed/seed-1.6-flash`, `bytedance-seed/seed-2.0-code`, `cohere/north-mini-code:free`, `dots-studio/dots-3-note-preview:free`, `inception/mercury-2`, `inception/mercury-2.5`, `liquid/lfm-2.5-2.6b:free`, `meituan/longcat-2.0`, `meta-llama/llama-3.2-1b-instruct`, `minimax/minimax-01`, `minimax/minimax-m1`, `minimax/minimax-m2`, `minimax/minimax-m2-her`, `minimax/minimax-m2.1`, `mistralai/mistral-medium-3`, `mistralai/mistral-medium-3.1`, `moonshotai/kimi-k2`, `moonshotai/kimi-k2-thinking`, `nousresearch/hermes-3-llama-3.1-405b`, `nousresearch/hermes-3-llama-3.1-70b`, `nvidia/nemotron-3.5-content-safety`, `nvidia/nemotron-3.5-content-safety:free`, `poolside/laguna-s-2.1`, `poolside/laguna-s-2.1:free`, `poolside/laguna-xs-2.1`, `poolside/laguna-xs-2.1:free`, `qwen/qwen-2.5-7b-instruct`, `qwen/qwen3-235b-a22b-thinking-2507`, `qwen/qwen3-vl-30b-a3b-thinking`, `stepfun/step-3.5-flash`, `tencent/hunyuan-a13b-instruct`, `tencent/hy3-preview`, `thinkingmachines/inkling-small:free`, `thinkingmachines/inkling:free`, `x-ai/grok-build-0.1`, `xiaomi/mimo-v2.5`, `xiaomi/mimo-v2.5-pro` |

## Rollback

Take a copy of the table first (`pg_dump --data-only -t model_cost_versions claw_routing`). To undo only this seed,
deploy the previous routing image, then run the transaction below on `claw_routing`. It retires the versions v20
wrote that are still active and brings back the version each one replaced; a model that was new in v20 goes back to
the stand-in. A price published after the seed is not touched. auth-service drops its cached rates within 300 s.
Tested 2026-11-30 on a copy of the production rows: the 621 active rows were identical to the dump afterwards.

```sql
BEGIN;
CREATE TEMP TABLE v20_rows ON COMMIT DROP AS
  SELECT m.id, m.provider, m.model_key, m.version
  FROM model_cost_versions m
  JOIN seed_executions s ON s.name = 'model-cost-list-prices-2026-v20'
  WHERE m.source = 'SEED' AND NOT m.is_admin_override AND m.is_active
    AND m.effective_from BETWEEN s.started_at AND s.completed_at;
UPDATE model_cost_versions m
  SET is_active = false, active_key = NULL, retired_at = now()
  FROM v20_rows v WHERE m.id = v.id;
UPDATE model_cost_versions p
  SET is_active = true, active_key = p.provider || ':' || p.model_key, retired_at = NULL
  FROM v20_rows v
  WHERE p.provider = v.provider AND p.model_key = v.model_key AND p.version = v.version - 1;
COMMIT;
```

## Proof (2026-11-30)

On a scratch database loaded with the 633 production rows, with the compiled seed service:
`outcome=APPLIED inserted=3 repriced=120` (117 replaced plus 3 new, each announced for auth's cache), then
`outcome=ALREADY_APPLIED inserted=0 repriced=0`. A field-by-field comparison found 120 active rows changed,
exactly this list; no history row rewritten; 27 administrator rows untouched; no class changed. On the local
development database the migration and the seed applied once, 37 listed keys held a synced price and were left
alone, and a second boot wrote nothing.
