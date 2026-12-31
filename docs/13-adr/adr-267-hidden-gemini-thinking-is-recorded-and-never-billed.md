# ADR-267: hidden Gemini thinking is recorded and never billed

- Status: Superseded by [ADR-357](adr-357-the-user-pays-for-thinking-once-on-every-provider.md) (2026-12-31, owner decision: the user pays for thinking).
  The record table and its route stay, for calls that gave nobody an answer.
- Amends: the thinking notes of [ADR-175](adr-175-model-calls-are-bounded-by-silence-not-by-the-clock.md) and
  [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md).
- QA: [unbilled-thinking-record](../qa-evidence/2026-12-03-unbilled-thinking-record.md).
- Code: chat `modules/chat-messages/` (`clients/unbilled-thinking.client.ts`, `managers/chat-execution.manager.ts`),
  auth `modules/quota/` (`unbilled-thinking` service and repository), table `unbilled_thinking_records`.

## Context

On Gemini's OpenAI-compatible surface, thinking tokens are left out of `completion_tokens` and show only in
`total_tokens`. Google charges the platform for them. Ordinary chat recorded nothing: no ledger row, no cost. The owner
decided to record them and their estimated cost, and not to charge users for them.

## Decision

1. **A table of its own.** auth-service owns `unbilled_thinking_records` (user, provider, model, thinking tokens,
   estimated cost, context, answered, time). No quota, credit, price, invoice or statistics query reads it, so it cannot
   move a billed number. A column on `weighted_usage_records` was rejected: `reasoning_tokens` there is a slice of
   billed output, and every sum over the table would have had to learn to skip it.
2. **One write route**, `POST /api/v1/internal/quota/unbilled-thinking` (service token, answers 204, not routed by nginx).
3. **chat-service records at the model chokepoint**, so every surface is covered: chat, regenerate, compare, judge,
   labs, agent runtime, tool loops, the vision helper, internal generate (buffered and streamed). The count is
   `total - prompt - completion`, only for provider `GEMINI`.
4. **The cost estimate** is the tokens at routing-service's reasoning rate, else the output rate, with the long-prompt
   tier. No published price: the cost is NULL, never zero and never a stand-in rate.
5. **Never in the way.** Sending is not awaited and never throws. A failure loses that record and logs a warning.
6. **A stream that was stopped, or failed after reporting usage, records what it reported** (`answered = false` for a
   failure). Nothing is ever estimated.

## Consequences

- No user's quota, tokens, credit, price or invoice changes. Specs compare the billing calls with and without thinking.
- Not recorded: a call that ends before the provider reports usage, a failed or cancelled internal generate,
  platform-paid internal calls (the caller books its own cost), other services that call Gemini themselves, and other
  providers with a similar gap.
- Gemini's native `generateContent` path is unchanged: it already counts thinking inside the completion, so it is
  recorded and billed as output today. The two paths therefore treat thinking differently. Changing that is a billing
  decision of its own.
- The admin cost view does not show these records: no existing field means "spent and not billed". Read them with SQL.
- Records stay after account deletion, like the other usage rows (they hold no content).
- Deploy auth-service first (migration and route). Chat first only loses records; nothing else changes.
