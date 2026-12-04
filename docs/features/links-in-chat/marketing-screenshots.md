# Links in chat: marketing screenshots and video

The public page `/features/links-in-chat` shows two of the real screenshots below, captured on 2026-12-04 from the
rebuilt local stack. There is no demo video: a recorded gap against
[rule 66](../../../rules/66-every-flagship-feature-ships-a-public-marketing-page.md), not a finished state.

## Captured

Files in `apps/claw-frontend/public/marketing/links-in-chat/` (English, light theme, 925 px conversation column from a
1280 px viewport; account name, wallet and sidebar left out). Footage: NASA, "How Does a Lunar Eclipse Work?".

| File                        | Size (px) | On the page | What it shows                                                                  |
| --------------------------- | --------- | ----------- | ------------------------------------------------------------------------------ |
| `watched-video-answer.webp` | 925 x 860 | Yes         | Pasted link, work log (read, downloading, transcribing), answer with times     |
| `captions-only-answer.webp` | 925 x 848 | Yes         | A summary answered from captions only: the work log has no download line       |
| `blocked-link.webp`         | 925 x 404 | No          | A platform that refused the link and the suggestion to upload the file instead |

`blocked-link.webp` is not published: it is a failure state, and it names a third-party platform as blocking us. The page
says in words that a platform may block a link.

**Retaken on 2026-12-04** (second pass, a clean test account): both published shots show the "Video" label and
"youtube.com" in the work log. The sizes are unchanged. Once a file has been deployed, give a replacement a new name;
a new height also goes into `marketing-scenes.constants.ts` (the test reads the real size).

## Wiring

Scene ids `LINKS_WATCHED_VIDEO` and `LINKS_CAPTIONS_ANSWER`, files and true sizes in `marketing-scenes.constants.ts`,
alt text and captions in `marketing-scenes-content/<locale>.constants.ts` (13 locales).

## Still to do

- A demo video (paste, ask, answer; waiting time cut, no sound, with a poster and a text summary), listed in
  `marketing-videos.constants.ts`.

Use footage that may be republished, a test account, a tidy chat, 1280 px width, no model price or plan figure, no real
person. Follow [the Threads retake guide](../clawai-threads/marketing-screenshots.md).

## What the page may claim

Only what [ADR-271](../../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md) says. Move
`FEATURES_LINKS_REVIEW_DATE` only after re-checking the copy against the ADR and these constants:
`MEDIA_LINK_MAX_PASTED`, `MEDIA_LINK_MAX_SEARCH_WATCHED`, `MEDIA_LINK_MAX_VIDEO_SECONDS`, `MEDIA_LINK_MAX_FILE_BYTES`
and the 480p format selector. A change to any of them changes the copy in 13 locales.
