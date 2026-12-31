# The default effort is really sent

Date: 2026-12-31. Services: chat-service, connector-service (one migration), setting texts. Owner decision.

| Before                                                                    | Now                                                                  |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| "Instant (default)" was ticked and nothing was sent: the provider decided | The server sends the lowest level the model takes, on every surface  |
| Judges and helper calls ran at the provider's default                     | They run at the lowest level                                         |
| The lists left out `none` and `minimal`                                   | They are listed, so Instant really turns thinking off where possible |
| A refused level outside a request (background work) would fail the answer | It is retried once without the level, everywhere                     |

Why and limits: [ADR-358](../13-adr/adr-358-a-call-nobody-picked-an-effort-for-gets-the-lowest.md).

## After the deploy

Sync the OpenRouter connector once, so models that must reason lose the `none` the migration gave them.

## Rollback

Turn `chat.lowestEffortByDefault` off in the settings page. No restart.
