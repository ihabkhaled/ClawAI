# ADR-357: the user pays for thinking, once, on every provider

- Status: Accepted (2026-12-31, owner decision). Built and tested; deploy state is in the QA record.
- Supersedes: [ADR-267](adr-267-hidden-gemini-thinking-is-recorded-and-never-billed.md) (ClawAI paid for Gemini's
  hidden thinking). Amends the thinking notes of [ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md) and
  [ADR-257](adr-257-highlight-jobs-use-the-daily-token-allowance.md).
- QA: [thinking-billing](../qa-evidence/2026-12-31-thinking-billing.md).
- Code: chat `utilities/hidden-thinking-usage.utility.ts`, `utilities/thinking-hold.utility.ts`,
  `managers/chat-execution.manager.ts`, `services/access-control.service.ts`; live
  `contracts/utilities/highlight-pick-output.utility.ts`.

## Context

Providers bill thinking as output. Most report it inside the completion count, so users already paid for it. Gemini's
OpenAI-compatible surface states it only in `total_tokens`, and ADR-267 made that ClawAI's cost. With an effort choice
the user decides how long the model thinks, so the owner decided that the user pays for it on every provider.

## Decision

1. **One rule adds thinking, on proof.** `gap = total - prompt - completion`. The gap goes into the output and its
   reasoning part when the provider is `GEMINI`, or when it equals the reasoning count the reply states. A gap of 0 means
   thinking is already inside. Any other gap is not billed. The reply's own numbers decide, so a provider that changes
   its report cannot be charged twice.
2. **Holds cover thinking.** A metered call always sends an output limit within its hold; a buffered call sent none.
   A Gemini Pro internal call holds its 2,048 token room, and Highlight reserves and quotes it. xAI's limit does not
   bound reasoning, so a reasoning Grok model is held `chat.grokThinkingHoldTokens` (default 8,192) more, without a
   longer answer. A charge never passes its hold: what is beyond it is ClawAI's cost.
3. **No answer, no charge for thinking.** A failed call, and a reply with no text and no tool call, keep their thinking
   as ClawAI's cost, in `unbilled_thinking_records`.
4. **Calls nobody asked for stay ClawAI's cost:** platform-paid internal calls, the research gate, model routing.
5. **Past usage is forgiven.** Nothing is recomputed or back-charged; old rows stay as they are.

## What each provider reports

| Provider and surface                   | Thinking is                               | Source                                                                                                      |
| -------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Gemini, OpenAI-compatible              | only in the total                         | measured live 2026-12-01: 3,000 + 20, total 6,952 (`gemini-thinking-replies.fixture.ts` holds more replies) |
| Gemini, native `generateContent`       | `thoughtsTokenCount`, added by the reader | `extractGeminiUsage`; also file transcription and Gemini images                                             |
| OpenAI chat and Responses              | inside completion (`output_tokens`)       | fixture 100 + 50 = 150 with 30 reasoning (`openai-responses-response.utility.spec.ts`)                      |
| xAI Grok                               | beside completion                         | fixture 32 + 9 + 94 = 135; if a reply states it inside, the gap is 0 and nothing is added                   |
| DeepSeek, OpenRouter, other compatible | inside completion                         | fixture 100 + 900 = 1,000 with 700 reasoning; the same arithmetic decides each real reply                   |
| Anthropic                              | inside `output_tokens`, no separate field | `extractAnthropicUsage`                                                                                     |
| Ollama and local runtimes              | inside `eval_count`                       | `extractOllamaUsage`                                                                                        |

Only the Gemini rows were measured on live replies. The others are the shapes the repository's fixtures hold; no paid
call was made for this change. That is why the rule checks each reply's own arithmetic instead of a list of providers.

## Consequences

- Gemini answers cost the user more credit and more daily tokens than before, by the thinking.
- Free Highlight picks stay paid by ClawAI, and their thinking now counts in the user's daily tokens, as in chat.
- Highlight estimates with a Gemini Pro pick are higher. A job approved before this can reach its limit and pause.
- A buffered metered answer is limited to the held 16,384 tokens by default, as a streamed one already was.

## Not covered

- Perplexity's `sonar-deep-research` may state reasoning outside its total. Nothing proves it, so it is not billed; the
  model has no published price, so a metered call to it is refused.
- A stream stopped before any usage report is charged on the text seen. Thinking that was never sent cannot be counted.
- The 8,192 token Grok room is a guess, not a measurement. Watch real Grok replies and change the setting.
- Gemini speech models report no thinking field, so there is nothing to charge.

## Rollback

Revert the chat-service image. No migration and no stored shape changed. `chat.grokThinkingHoldTokens` at 0 turns the
Grok room off.
