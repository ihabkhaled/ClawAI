# The user pays for the model's thinking, once, on every provider

Date: 2026-12-31. Services: chat-service, live-service, connector-service, setting texts. Owner decision of 2026-12-31.

## Before and now

| Before                                                                | Now                                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ClawAI paid for Gemini's hidden thinking                              | The user pays for it as output, in credit and in daily tokens                     |
| Grok reasoning was charged in chat, not in streamed internal calls    | One rule charges it on every path                                                 |
| A buffered call sent no output limit, so it could pass the money held | A metered call always sends a limit within its hold                               |
| Money was held for a Gemini Pro answer without its thinking room      | The room is held, and Highlight reserves and quotes it                            |
| Grok could think past the money held                                  | 8,192 more tokens are held (`chat.grokThinkingHoldTokens`), the answer no longer  |
| A stopped answer was estimated without the thinking shown             | The thinking shown counts in the estimate                                         |
| No Gemini model ever got an effort level                              | The `models/` prefix is ignored when levels are looked up (connector sync needed) |

A call that gives no answer, and calls ClawAI makes for itself, stay ClawAI's cost. Past usage is not charged.

## Why

The user picks how hard the model thinks, so the thinking is part of what they buy
([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)).

## Wording

The terms, pricing and marketing texts never promised free thinking, so none changed. The admin text of
`chat.effortEnabled` did, and was corrected in 13 languages.

## After the deploy

Sync the Gemini connector once, so its models get their effort levels.

## Rollback

Revert the images. No migration.
