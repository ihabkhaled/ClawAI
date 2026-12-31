# The chat's Deep research card shows the privacy warning

Date: 2026-12-31. Services: frontend, research-service. Found by the browser check on a local stack.

## Before and now

| Before                                                                                   | Now                                                        |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| "Run Deep research" under an AUTO answer did nothing for a question with private details | The privacy warning opens, as on the page and the composer |
| After closing a box from that card, its button stayed disabled                           | The button works again                                     |
| A Stripe secret or restricted key in a question was not seen as a credential             | It is refused like other keys                              |

The pattern check still looks for known shapes only and can miss things.
