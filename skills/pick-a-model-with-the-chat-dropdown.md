# Skill: pick a model with the chat dropdown

**When:** any screen, form, dialog or setting where a person chooses a model. Admin pages included.
**Rule:** [rules/71](../rules/71-admins-choose-models-from-the-shared-picker.md).

Never a text box. Never your own `<Select>` or list of buttons. The chat dropdown already has search, provider
groups, sizes, cost marks and locked rows, and every new model appears in it by itself.

## What to import

All paths are under `apps/claw-frontend/src/`.

| You need                                          | Use                                                                                                             | Copy from                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| One model, in any screen                          | `ModelPicker` (`components/chat/model-picker.tsx`) with `groupedModelsToPickerGroups(useAvailableModels())`     | `components/threads/thread-model-picker.tsx`                  |
| A platform-paid chain (Live, Highlight Studio)    | `usePlatformModelCatalog` + `platformModelChainView` + `PlatformModelPickerField`                               | `components/admin/highlights/admin-highlight-model-chain.tsx` |
| One model, only from providers a service can call | `textModelGroupsForProviders(groupedModels, providers)` (`providers` comes from that service) + the field above | `hooks/admin/use-watchdog-ai-model-picker.ts`                 |
| Several models at once                            | `components/chat/parallel-model-selector.tsx`                                                                   | `/chat/compare`                                               |

## Steps

1. Write the test first: the screen renders the picker and **no text input** for the model.
   Copy `components/admin/highlights/__tests__/admin-highlight-model-chain.test.tsx`.
2. Put the data in a hook, keep the TSX to rendering.
3. Store `{ provider, model }` from the one pick. Decode it with `decodeModelValue`. No separate provider control.
4. A saved model that is no longer listed stays visible and marked (`platformModelChainView` does this).
5. Check it again on the server. A route that saves the choice refuses a model the catalogue does not offer, and
   still lets an unchanged choice (or switching the feature off) be saved. Copy
   `apps/claw-live-service/src/modules/model-choice/services/platform-model-choice.service.ts`.
6. Run the check: `node --test tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs`.

## Not a model choice

A search box, a filter over past usage, a name pattern in a policy, the name of a new local model to download and
the form that creates a connector are not covered. If the check flags one, add the file to its allow-list with the
reason.

## Why this exists

Typed model names shipped twice. Highlight Studio let an admin save a model with the wrong request shape
(2026-11-30). The watchdog AI page shipped a provider list of two and a text box for the model (2026-12-11),
because the rule was only checked on screens that had written their own test. The check in step 6 reads every screen.
