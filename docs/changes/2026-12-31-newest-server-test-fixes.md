# Fixes from testing the newest server changes

Date: 2026-12-31. Services: chat, research, file, frontend, shared-types.

| Before                                                                            | Now                                                                                                         |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A chat share link of a suspended or banned owner stayed public                    | The page and its images are a 404, the RSS and sitemap feeds leave it out, and no answer from auth is a 503 |
| The web app gave up on a chunked upload after 30 s while the server went on       | The complete call waits 180 s                                                                               |
| A new version of a shared report left the language picked but showed the original | The choice goes back to the original                                                                        |
| A late translation status answer could end the wait                               | It is cancelled before the answer is kept                                                                   |
| A refused paid search still counted against the day                               | It is given back                                                                                            |
| A planner call longer than the lease could be paid twice                          | The lease covers the call                                                                                   |
| Picture cards: a metadata write could allow a second paid check                   | The record is kept by the database                                                                          |
| Picture cards: a trailing dot or a redirect got past the stock-agency block       | Both are refused                                                                                            |

Why the chat share is hidden and not revoked: a lifted suspension brings it back, and no read deletes user data.
Research links are revoked instead (ADR-355). The sitemap count still includes hidden links.
Picture cards stay switched off. An operator domain blocklist is still not applied to a picture's redirects.
