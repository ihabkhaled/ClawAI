# Picture cards under an answer

Date: 2026-12-31. Services: chat, file, research, web. Owner decision. **Switched off.**

| Before                                        | Now, once switched on                                                                   |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| An answer listed its web pages as links only  | Up to 4 small pictures from those pages, enlarged in place, with download and a link    |
| The picture address of a page was thrown away | It is kept with the cached page (`page_cache.pictureUrl`), also while the switch is off |

Why and limits: [ADR-359](../13-adr/adr-359-picture-cards-are-our-own-checked-copies.md).

## Switch it on

1. Settings page, group "Links and files": `chat.answerPictures.enabled`. No restart.
2. An admin must have set a `VISION_HELPER` model that can see. Without one nothing is fetched.
3. The user's plan needs helper vision.
4. Only pages read after this deploy have a picture address.

## Deploy

Additive migrations: an enum value in file-service (plus one that only acts after a rollback), a nullable column and an
index in research-service. Deploy both before the
switch is turned on; chat-service only calls their new routes then.

## Rollback

Turn the switch off: cards disappear at once and nothing more is fetched or paid. Kept copies expire by themselves.
File-service going back to an older image after the switch was on needs one SQL file first:
[runbook](../11-runbooks/runbook-web-picture-rollback.md).
