# Two missed thinking reports are billed, and the fifth effort level is called Ultra

Date: 2026-12-31. Services: chat-service, frontend, shared-utilities. Owner decisions of 2026-12-30 and 2026-12-31.

## Before and now

| Before                                                                       | Now                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| Gemini thinking relayed raw by a custom connector or gateway was not charged | The user pays for it once, as on the Gemini connector  |
| Perplexity deep research thinking was not counted                            | Counted once, from the number Perplexity states        |
| The effort level between High and Max was called "Extra high"                | "Ultra", in 13 languages. The sent value stays `XHIGH` |

A gap nothing proves to be thinking is still not billed. Past usage is not charged.

## Why

The owner decided that the user pays for hidden thinking on every provider
([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)) and named the levels Instant, Low,
Medium, High, Ultra, Max.

## Rollback

Revert the images. No migration, no stored value changed.
