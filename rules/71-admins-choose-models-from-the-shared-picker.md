# 71 — A model is picked from the chat dropdown, never typed

**Status:** STRICT (owner order, 2026-11-30; repeated and widened 2026-12-11) · **Owner:** platform ·
**Extends:** [rules/59](59-chat-surfaces-are-one-pipeline.md) (one picker for every chat surface),
[rules/11](11-dtos-and-validation.md) · **Skill:** [pick-a-model-with-the-chat-dropdown](../skills/pick-a-model-with-the-chat-dropdown.md)

## Purpose

Admin > Highlight Studio asked the admin to **type** a connector and a model name and to choose a "request style". A
`GEMINI` row was saved with the `OLLAMA` style, the server accepted it, and every call of that model was dialled in the
wrong shape. A typed name is a guess the screen cannot check, and a setting that follows from another setting is a way
to store a contradiction.

On 2026-12-11 it happened again: the watchdog AI page shipped a list of two providers and a text box for the model.
This rule existed, but only screens that had written their own test were checked. A repo-wide check now reads every
screen.

## Applies to

Every screen and every route, for admins **and users**, that selects an **existing** model, connector or model
endpoint: platform model chains
(Live, Highlight Studio), the watchdog AI settings, the AI action dialog, the escalation chain, routing chain entries, assistant and judge roles, thread and generation settings, plan
defaults, and any new one. It does not apply to a screen that **defines** something new: creating a connector or a
provider, pulling a new local model, publishing a price for a model row already chosen, or a pattern that matches many
names (a policy regex, a search box, a list filter).

## Mandatory rules

1. **The screen offers a list, with the chat picker.** `components/chat/model-picker.tsx` over the chat model source
   (`useAvailableModels`). No text input for a model, connector, provider or deployment id. A surface whose list is a
   different registry (Smart Router chain entries use routing deployments) still offers a list. **No screen builds its
   own model list**: no `<Select>` of models, no list of model buttons. One model uses `ModelPicker`; several at once
   use `components/chat/parallel-model-selector.tsx`.
2. **One choice, one value.** Connector and model come from the same pick. Anything that follows from the pick (the
   request style, the deployment id) is derived and has no control of its own.
3. **Offer only what can really run.** The list is cut to what the calling code can dial: for platform-paid chains,
   `platformModelCatalog` keeps the connectors of `platformModelApiStyleFor`, drops media generators, and keeps only
   image-capable models (catalog capability data, never a name guess in the screen) for a chain that sends images.
4. **A derived value has one source.** The request style per connector lives only in
   `packages/shared-types/src/enums/platform-model-api-style.constants.ts`. The admin screens, the save guard and both
   model clients read it. No second table.
5. **The server checks again.** A screen is not a control. A route that saves a model choice refuses: a style that is
   not the connector's; a new or changed entry the catalog does not offer, no client can dial, or that generates media;
   a new frame-chain entry without image input. In live-service this is `PlatformModelChoiceService`
   (`modules/model-choice/`). Each refusal has a stable code that the screen translates.
6. **An outage never accepts a new choice and never blocks an old one.** If the catalog cannot be read, a new or changed
   entry gets a clear `503` code. An entry the saved version already holds is not asked about, so every other setting
   (an emergency stop included) can still be saved. A reorder or a corrected style is not a change.
7. **A saved value that left the catalog stays visible.** It is shown under its stored name, marked unavailable, and it
   is never replaced, removed or respelled by the screen. While the list is loading or unreadable, nothing is marked.
8. **Compare model ids with `modelMatchKey`** (`@claw/shared-utilities/model-match-key`): `models/gemini-x` and
   `gemini-x` are one model.
9. **A read-only role keeps no write dependency.** The save guard asks connector-service with the service token, so it
   is provided only in modules the API loads, never in a module the key-less Highlight worker loads
   (`highlight-worker-graph.spec.ts`).

## Adding a platform-paid connector

Teach both live-service model clients to dial it, add it to `PLATFORM_MODEL_API_STYLE_BY_CONNECTOR`, and extend the
tests. The screens and the save guard follow without another change.

## Mechanism

| Check                                                      | Test                                                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Every screen**: no typed model, no hand-built list       | `tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs`                                                                |
| The Highlight chain editor renders no text input at all    | `apps/claw-frontend/src/components/admin/highlights/__tests__/admin-highlight-model-chain.test.tsx`                           |
| What the platform picker offers and how a lost model shows | `apps/claw-frontend/src/utilities/__tests__/platform-model-chain.utility.test.ts`                                             |
| Smart Router chain entries have no deployment id box       | `apps/claw-frontend/src/components/admin/smart-router/__tests__/smart-router-add-entry-form.test.tsx`                         |
| The save guard                                             | `apps/claw-live-service/src/modules/model-choice/__tests__/platform-model-choice.service.spec.ts` and both policy admin specs |
| The style table                                            | `packages/shared-types/src/enums/__tests__/platform-model-api-style.spec.ts`                                                  |
| The worker keeps no catalog client                         | `apps/claw-live-service/src/app/__tests__/highlight-worker-graph.spec.ts`                                                     |

A new screen that selects a model adds its own "renders no free-text model input" test beside it.

## Forbidden patterns

- `<Input aria-label={t('...model')}>` or any text box whose value becomes a stored model, connector or deployment id.
- A `<Select>`, radio group or button list of models built by the screen itself.
- A hard-coded list of two or three providers where the catalogue has more.
- A dropdown for a value the code can derive from another choice.
- A server DTO that accepts `{ connector, model }` strings and checks only their shape.
- Replacing a stored model that left the catalog with the first option of the list.

## Enforcement

- Mechanism: `tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs` - no screen builds its own model list.
