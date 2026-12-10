# Change - Tool turns on gpt-5.6 and later use OpenAI's Responses API

## Files

- `apps/claw-chat-service/src/modules/chat-messages/constants/openai-responses.constants.ts`
- `apps/claw-chat-service/src/modules/chat-messages/constants/openai-responses-request.constants.ts`
- `apps/claw-chat-service/src/modules/chat-messages/types/openai-responses-*.types.ts`
- `apps/claw-chat-service/src/modules/chat-messages/types/provider-stream.types.ts`
- `apps/claw-chat-service/src/modules/chat-messages/types/stream-execution.types.ts`
- `apps/claw-chat-service/src/modules/chat-messages/utilities/openai-responses-*.utility.ts`
- `apps/claw-chat-service/src/modules/chat-messages/utilities/provider-stream-reader.utility.ts`
- `apps/claw-chat-service/src/modules/chat-messages/utilities/provider-tool-translation.utility.ts`
- `apps/claw-chat-service/src/modules/chat-messages/utilities/__tests__/openai-responses-*`
- `apps/claw-chat-service/src/modules/chat-messages/utilities/__tests__/provider-tool-translation.utility.spec.ts`
- `apps/claw-chat-service/src/modules/chat-messages/managers/chat-execution.manager.ts`
- `apps/claw-chat-service/src/modules/chat-messages/managers/provider-stream-executor.manager.ts`
- `apps/claw-chat-service/src/modules/chat-messages/__tests__/openai-responses-routing.manager.spec.ts`
- `apps/claw-chat-service/src/modules/chat-messages/__tests__/provider-stream-executor.manager.spec.ts`
- `packages/shared-utilities/src/token-usage/extract-openai-usage.utility.ts`
- `packages/shared-utilities/src/token-usage/__tests__/extract-openai-usage.spec.ts`
- `packages/shared-utilities/README.md`
- `docs/04-backend/service-guide-chat.md`
- `docs/changes/2026-12-10-new-models-answer-research-checks-chat-router-dropdown.md`
- `docs/qa-evidence/2026-12-10-gpt6-tool-turns.md`

## Before

- A gpt-5.6 or gpt-6 model answered plain chat, but a turn with tools (plugins, media tools, Runtime V2) was refused by
  OpenAI on `/v1/chat/completions` and another model answered instead.
- A prompt-cache write reported by an OpenAI-compatible reply was billed as plain input.

## Change

- For provider `OPENAI`, gpt-5.6 or later, a turn that offers tools or carries a tool round goes to `/v1/responses`,
  buffered and streamed. The request, the reply and the stream events are translated at that boundary; the rest of
  the pipeline still speaks Chat Completions.
- The model's reasoning items are sent back with the tool results (`store: false`).
- A catalog over 128 tools uses the prompt-JSON lane. A stream that ends with no terminal event is a provider failure.
  A tool call whose arguments were cut off is dropped.
- `$defs` / `definitions` in a tool schema stay at the root, so a local `$ref` resolves.
- Gemini is only sent Google's own `extra_content`.
- `cache_write_tokens` is read as `cacheCreationPromptTokens`, buffered and streamed.

## Now

A tool turn on gpt-5.6 or gpt-6 is meant to be answered by the picked model. This is proven against a fake OpenAI
only: no working OpenAI key was available locally, so check one real tool turn on production after the deploy.
Details: [chat service guide](../04-backend/service-guide-chat.md).

Not changed: prices. The production `OPENAI` rows for the gpt-6 family have no cache-write rate, so a cache write on
those models is still billed at the input rate until an administrator publishes one.

## Why

The owner reported that new models "are not working and falling back". This closes the tool-turn part left open by
[the earlier fix](2026-12-10-new-models-answer-research-checks-chat-router-dropdown.md).
