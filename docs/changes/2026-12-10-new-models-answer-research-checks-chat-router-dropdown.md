# Change - New models answer, a yes/no check is not searched, Smart router uses the chat dropdown

## Files

- `apps/claw-chat-service/src/modules/chat-messages/**`
- `apps/claw-chat-service/src/common/constants/**`
- `apps/claw-chat-service/src/common/enums/narration-kind.enum.ts`
- `packages/shared-utilities/src/model-context-window/**`
- `apps/claw-routing-service/src/modules/assistant-models/**`
- `apps/claw-frontend/src/components/admin/smart-router/**`
- `apps/claw-frontend/src/constants/*`
- `apps/claw-frontend/src/enums/*`
- `apps/claw-frontend/src/hooks/admin/**`
- `apps/claw-frontend/src/lib/i18n/locales/narration-translations.ts`
- `apps/claw-frontend/src/types/*`
- `apps/claw-frontend/src/utilities/**`
- `rules/50-agentic-research-loop-and-narration.md`
- `rules/51-router-candidates-and-model-window-fit.md`
- `skills/add-a-helper-model-role.md`
- `docs/04-backend/service-guide-chat.md`
- `docs/04-backend/service-guide-routing.md`
- `docs/03-architecture/payg-credit.md`
- `docs/05-frontend/utilities-reference.md`
- `packages/shared-utilities/README.md`
- `docs/features/ai-native-engineering-os/inventory.snapshot.json`
- `.ai/manifests/*`
- `context/testing-map.md`
- `context/workspace-map.md`
- `docs/15-ai-context/ai-context-pack.md`
- `wiki/**`

## Before

- All seven gpt-6 models were refused by OpenAI (`max_tokens is not supported with this model`), so each pick was
  answered by a gpt-4 model.
- A long chat capped the answer at 512 tokens. Gemini 4 Hydrogen spent them thinking, returned nothing, and the turn
  fell back.
- Choosing an effort level sent OpenAI a `reasoning` field, which it refuses.
- Asking "so it is suspended, yes or no?" about something the chat already said started a new web search.
- The Smart router page had its own short provider and model lists, without most connectors.

## Change

- The OpenAI request shape applies to gpt-5 and every later generation; gpt-6 gets a 400k context window.
- A hosted model's default output cap is 16,384 whatever the prompt's length.
- OpenAI gets `reasoning_effort`.
- The council and planner answer a yes/no check from the chat. When they do search again, the work log says the
  information is not in the chat.
- Smart router pickers are the chat's model dropdown, filtered to models that can do each job; routing refuses the rest.

## Now

Picking a gpt-6 model is answered by that model. Long chats get a full answer. A yes/no check is answered at once. Every
connected model that can do a helper job can be picked for it.

Not fixed by this change: gpt-5.6 and gpt-6 turns that carry tools (plugins, media tools) fell back. Fixed the same
day by [the Responses API change](2026-12-10-gpt6-tool-turns-use-responses-api.md).

## Why

The owner reported that most new models "are not working and falling back", that a yes/no question was searched, and
that the Smart router list did not show the other connectors.
