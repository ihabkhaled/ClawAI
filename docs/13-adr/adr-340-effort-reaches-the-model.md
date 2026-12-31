# ADR-340: Effort reaches the model: one header, a stored turn value and a per-model list

**Status:** Accepted, 2026-12-30. Amended by [ADR-358](adr-358-a-call-nobody-picked-an-effort-for-gets-the-lowest.md): the
server now sends the lowest level when nobody picked one.

## Context

The owner decided that effort must really reach the model, that it is Instant until the user picks, and that Low,
Medium, High, Ultra (`XHIGH` on the wire) and Max work in normal chat, every chat surface and the coding agent. Until now the agent's
effort only sized the run budget.

## Decision

- **Dark behind a switch.** `chat.effortEnabled` (registry setting, default off).
- **Only a pick is sent.** Clients send `X-Claw-Effort` only after the user picks. No request body changes, so an older
  server ignores it and no DTO of any surface had to grow.
- **Stored with the turn.** The user message keeps `metadata.effortProfile`, so background work (routed turns, Deep
  Research, runtime loop) uses the level the turn was sent with.
- **One place applies it.** `ChatExecutionManager` resolves the level against the connector model's `effortValues`,
  stepping down, never up, and marks the answer when the applied level differs.
- **The list is data.** `connector_models.effort_values`, from the provider listing where it says, else a documented
  exact-id table. A provider refusal is retried once without the field.
- **Two controls in the coding agent.** "Run size" (`clawAI.effortMode`, `--effort`) stays the run budget. "Model
  effort" (`clawAI.modelEffort`, `--model-effort`) is how hard the model thinks. Neither changes the other.

## Consequences

- A default request is unchanged; a higher level costs more tokens.
- Table values are unverified until a live call proves them.
- The Gemini native body and Anthropic outside the native Messages transport carry no level; the user is told.
- Lists read from a listing appear only after a model sync.
- The agent shows its Model effort control even while the server switch is off; the server then ignores the value.
- There is no per-plan cap and no per-thread default; the plan's question about the Free plan is unanswered.

Details: [chat service guide](../04-backend/service-guide-chat.md), [connector service guide](../04-backend/service-guide-connector.md).
