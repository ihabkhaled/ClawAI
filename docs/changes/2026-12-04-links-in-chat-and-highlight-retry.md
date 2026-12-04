# Links in chat, and Highlight retry, visibility and instructions (2026-12-04)

The owner asked for a retry button on unsuccessful Highlight jobs, a visibility choice for automatic YouTube uploads,
free instructions for the AI, and for chat to read and watch links to videos, posts and pictures on the supported
platforms. Existing Highlight and Live utilities are reused. Each part has its own QA record under
[docs/qa-evidence](../qa-evidence/).

## Owner decisions

| Decision                                                                           | Record                                                                                   |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Retry with the same choices; the failed job's file is kept for some hours          | [ADR-270](../13-adr/adr-270-highlight-retry-style-request-visibility-and-kept-upload.md) |
| Automatic uploads use the visibility the user chose, private by default            | [ADR-270](../13-adr/adr-270-highlight-retry-style-request-visibility-and-kept-upload.md) |
| Chat reads public captions, titles and descriptions; no cookies, logins or proxies | [ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md)             |
| Downloading, transcribing and watching are paid from the user's credit             | [ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md)             |
| Videos found by chat's own search are downloaded too, at most one per message      | [ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md)             |

## Added

- live-service: internal endpoints that describe a public link and fetch its media; every byte is scanned first.
- chat-service: pasted links (up to two) are read on every chat surface; a model decides whether the video must be
  watched, in any language; when unsure it reads text only.
- Highlight Studio: retry button, visibility choice with a public warning, instructions field.
- Public page `/features/links-in-chat` in 13 languages.

## Fixed

- Every Gemini video turn failed because the model name carried `models/` twice; Gemini speech had the same fault.
- A caption read that failed or ran late no longer counts as "no captions", so it cannot start a paid download. The
  title and description are still shown.
- The work log names the site, answers no longer quote internal codes, and only in-app recordings are labelled
  "Video note".

## Deploy notes

- One migration in live-service (`20261204100000_highlight_retry_style`): earlier automatic uploads become private.
  It must run before the new live API and Highlight worker.
- live-service and file-service go before or with chat-service; an older live-service refuses the picture-only
  request. The frontend goes after live-service.
- No new environment variable.

## Known gaps, recorded

- A real YouTube upload with the chosen visibility was not run; YouTube may restrict visibility for unaudited apps.
- A post on X with a photo is read as text only.
- Some platforms refuse anonymous reading; the answer says so and suggests uploading the file.
- If a platform leaves subtitles out of its page data, the video looks uncaptioned.
- In Compare, an English question about a link can still be answered in the language of earlier threads (7 of 22
  lane answers in testing). Normal chat answered 42 of 44, then 5 of 5, in English.
- The new translations have had no native-speaker review.

knowledge delta: ADR-270 and ADR-271, ADR index, ADR-243 and ADR-251 notes, upload entry points, service guides,
workspace CLAUDE.md notes, flagship features, marketing screenshot guide, QA records and this change record.
