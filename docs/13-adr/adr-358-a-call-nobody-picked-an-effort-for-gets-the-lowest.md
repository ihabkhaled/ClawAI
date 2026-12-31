# ADR-358: a call nobody picked an effort for gets the lowest one

- Status: Accepted (owner decision, 2026-12-31). Built and tested; deploy state is in the QA record.
- Amends: [ADR-340](adr-340-effort-reaches-the-model.md) ("only a pick is sent", "a default request is unchanged").
- QA: [effort-default](../qa-evidence/2026-12-31-effort-default.md).

## Context

The menu ticks "Instant (default)" before a pick, but nothing was sent, so the provider's own default applied: `medium`
on GPT-5.5 and later, `high` on Grok 4.5 and later and on DeepSeek. The user pays for that thinking
([ADR-357](adr-357-the-user-pays-for-thinking-once-on-every-provider.md)) without having chosen it.

## Decision

1. **The server applies the default.** A call without a pick is resolved as Instant in
   `ChatExecutionManager.withTurnEffortOptions`, the one place every surface passes. Clients still send
   `X-Claw-Effort` only for a pick, so no web or coding agent release is needed and old clients are covered.
2. **Instant means:** thinking off (`none` or `minimal`) where the model lists it, else its lowest listed level. A model
   with no listed level is sent nothing. An Ollama lane already sends `think: false`.
3. **The list decides, not code.** `connector_models.effort_values` now holds `none` and `minimal` where the provider
   documents them. This matters: GPT-5.1, 5.2 and 5.4 and Gemini 2.5 Flash-Lite do not think unless asked, so sending
   `low` would have raised their cost. OpenRouter gets `none` unless its listing says reasoning is `mandatory`.
4. **A refusal never fails the answer.** It is resent one level lower, then without the field (three attempts at most;
   only the answered one is billed). The refused word is then left out of
   default calls to that model for a day (in memory, per replica), and the next level up is used. A pick is never filtered.
5. **Judges, graders and input readers** get the default too, whatever the user picked.
6. **Not a pick:** the default is not stored on the message and leaves no notice.
7. **Switch:** `chat.lowestEffortByDefault` (registry setting, default on, live). It works on its own:
   `chat.effortEnabled` only decides whether people can pick.

## Consequences

- Answers without a pick are cheaper and faster, and think less. Anyone who wants more picks a level.
- The first default call to a model with a wrong list costs one refused request.
- The levels come from vendor pages read on 2026-12-31. No paid call was made.

## Not covered

- Anthropic outside the native Messages transport (used when prompt caching is on) has no effort field, so the
  provider's default still applies. Model data cannot fix it: it needs the native transport.
- Gemini's native body now sends `thinkingConfig` (amended 2026-12-31); the 2.5 budgets were not probed live.
- `gpt-5` stays at `low`: it also takes `minimal`, but its web search tool is refused there (not probed).
- Highlight's caller-settled picks keep their own thinking table. Other `internal/generate` calls send the lowest level
  unless the caller asks to think (amended 2026-12-31).

## Rollback

Turn `chat.lowestEffortByDefault` off: calls without a pick are sent as before. The migration only changes lists.
