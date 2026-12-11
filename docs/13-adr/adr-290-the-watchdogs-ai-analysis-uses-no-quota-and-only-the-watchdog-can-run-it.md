# ADR-290: The watchdog's AI analysis uses no credit or quota, and only the watchdog can run it

- Status: Accepted (2026-12-11, owner decision). Amends section 5 of
  [ADR-282](adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md): the daily spend cap, the
  typed prices, the 200-calls-a-day limit and the button that ran an analysis are gone.
- Rules: [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 71](../../rules/71-admins-choose-models-from-the-shared-picker.md),
  [rule 28](../../rules/28-billing-integrity-and-api-contracts.md), [rule 63](../../rules/63-docs-move-with-code.md).

What this is for: why this one model call skips every credit and quota, and what protects it instead. Read it before
changing anything under `apps/claw-security-watchdog/src/ai-alerts/`.

## Context

The owner asked for two things: the same choice of providers as chat, not only Gemini and OpenAI; and no credit, monthly,
weekly or daily limit on this call, as an exception, on condition that nothing but the watchdog can run it and that it is
authenticated, encrypted and throttled.

## Decision

### 1. The exception

The analysis is the platform's own security tool. It has no user, no plan and no wallet, and a limit that runs out
would remove the explanation during the attack that used it up. The watchdog takes the provider key from
connector-service and calls the provider itself, so no user credit or token quota is read or charged. The cost is on the
platform's provider account. This exception covers this call only. It is not a pattern for any other feature.

### 2. Nothing outside the watchdog can run it

- There is **no endpoint anywhere** that runs this model call: not in the watchdog, connector-service or chat-service.
  `POST /api/admin/watchdog/ai/analyses/:id` was removed and is now an unknown route (404).
- The only callers are the once-a-minute timer and the step before an alert e-mail, both inside the watchdog process.
- The routes receive the stores and the catalogue check, never the analyst.
  `only-the-watchdog-runs-analysis.spec.ts` fails if the routes file reaches it, or a third caller appears.
- What an admin can still do, behind the live-session admin check, the request limit and the forged-token ban: switch it
  on or off, choose the provider and model, and read results. No route accepts a prompt or an alert to analyse.

### 3. A fixed throttle

At most **3 calls a minute and 30 an hour**. The two numbers are constants in code: no API, database setting or
environment variable raises them. The start times are kept in one Mongo document and taken with one atomic update, so
many callers at once cannot pass the limit and a restart does not reset it. A call that fails counts too. A throttled
alert is not analysed now: its e-mail leaves without an explanation and the timer picks it up later.

### 4. Authenticated and encrypted

- The key is fetched at call time with the service token, over the internal https connection.
- The provider call must be `https`. An `http` base URL, a URL with credentials in it or an unfilled
  `{ACCOUNT_ID}` is refused **before the key is attached** (`connector-unavailable`).
- Redirects are errors. The key is never stored, logged or put in an error.
- A connector's gateway headers are sent, but can never replace the `Authorization` header.

### 5. Which providers

OpenAI, Anthropic, Gemini, DeepSeek, Grok, Ollama cloud and the OpenAI-compatible presets (OpenRouter, Groq,
Cerebras, SambaNova, DeepInfra, Fireworks, Together, Mistral, Moonshot, Z.ai, Qwen, Cloudflare, Vercel AI Gateway,
Perplexity, Cohere), each on its `/chat/completions`. Not AWS Bedrock (signed requests), llama.cpp (local) or a custom
OpenAI-compatible provider (any host).

### 6. The model is checked on save

Saving a new or changed model asks connector-service whether it is an exposed, active chat model of that provider.

| Answer                       | Result                       |
| ---------------------------- | ---------------------------- |
| It is not offered            | `400 AI_MODEL_UNKNOWN`       |
| The catalogue cannot be read | `503 AI_CATALOG_UNAVAILABLE` |

The stored model is never asked about, so it can be saved during an outage. Switching off always works; if the new model
sent with it was not confirmed, the old choice is kept.

## What this does not protect against

- **There is no money limit any more.** The worst case is 720 calls a day, each up to about 2,000 input and 4,096
  output tokens, at whatever the chosen model costs. A provider-side budget is the only money stop.
- Someone with an admin account can choose an expensive model. They still cannot run it faster than the throttle.
- Someone with write access to the watchdog's Mongo can delete the throttle document. Someone who can run code in the
  watchdog container holds the service token and can read provider keys from connector-service directly, which this
  decision does not change.
- An attacker who raises many high alerts uses up the throttle, so some real alerts get no explanation for a while.

## Rejected

- An internal endpoint that runs the model for the watchdog: one more thing to attack, and a place that skips quotas.
- Keeping a spend cap: the owner asked for none.

## Consequences

- Settings are now `enabled`, `provider` and `model`. Old documents with a cap, prices or costs still read; those fields
  are ignored.
- `GET ai` returns `limits: { callsLastHour, maxCallsPerHour, maxCallsPerMinute }` instead of today's spend.
- An alert is analysed once. Nobody can ask for it again.
- No new environment variable.

## See also

- [Runbook](../11-runbooks/runbook-watchdog-auto-block.md#ai-analysis) ·
  [explorer API](../04-backend/watchdog-explorer-api.md#blocks-and-ai-analysis-adr-282)
