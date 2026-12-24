# Chat service: where a model's context window comes from

Part of the [chat service guide](service-guide-chat.md). Decision: [ADR-086](../13-adr/adr-086-conversational-context-composer.md).

`ModelContextWindowClient.findContextWindowTokens` answers one question for every surface (chat, compare, agent runs, deep research):
how many tokens the picked model can read. It asks in this order and stops at the first number:

1. routing-service, `GET /internal/router-models/context-window/:provider/:model`. It has rows for OpenAI, Gemini, Ollama, Anthropic and Grok.
2. The connector catalog: `contextWindowTokens` of the models snapshot, which `ModelCapabilityClient` already caches for a minute. This
   is the only source for a gateway model (OpenRouter). Added on 2026-12-24.
3. Nothing known: the caller uses the provider default (32,768) or the conservative window (8,192).

A failed lookup never stops a message. History is capped at 96,000 tokens (`MAX_HISTORY_INPUT_TOKENS`) even on a larger model.

To check one model in the logs, look for `no routing row for <provider>/<model>` and for `truncateToTokenBudget`: a budget of about
24,000 tokens means that both catalogs had no window.
