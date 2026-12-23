# ADR-320: Platform audio and video are handed back behind an admin switch

- Status: Accepted (owner decision). Extends [ADR-271](adr-271-chat-reads-and-watches-public-platform-links.md).
- Date: 2026-12-22

## Context

"Give me this as mp3" with a YouTube link was refused: ClawAI only read such links to answer questions. The owner decided
that the file is handed back together with a short summary, and accepts the terms-of-service and blocked-access risk. The
decision had to stay reversible without a release.

## Decision

- **live-service does it** (`POST /api/v1/internal/platform-media/deliver`), with the same download path, address checks,
  slots and scan as reading a video. It returns MP3, M4A or MP4.
- **Switches, on by default.** One for the whole feature and one per format, on the live-service settings screen. Off
  means a plain refusal; reading and summarising links keeps working.
- **The user confirms the right to use the media**, once per link. Nothing is downloaded before that.
- **Small by setting.** Length, size, height, time, how many at once and how many per user and day. Over a limit the
  reply gives the number.
- **No login, no cookies, no way around a block.** Private, live, paid or blocked media is refused with its own code. The
  paid fetch of [ADR-302](adr-302-highlight-paid-fetch-for-refused-youtube-links.md) is not used here.
- **The origin stays with the file.** The file and its tags say `platform`, and everything made from it carries that too.
  An admin can stop such files from being emailed or saved to Drive.
- **Charged as tokens, not as a daily slot.** Only the summary uses a model, and chat-service asks it through
  `FileHelperModelManager`, the user's own call path, so the summary is paid in tokens like any answer. The owner allowed this
  ("it is okay to consume from tokens", 2026-12-22). The download and the hand-back itself cost no tokens and no slot. A failed
  summary, or a refusal for lack of credit, still delivers the file. An earlier build asked the summary through a helper that
  charges nobody; it was moved so the text and the code agree.

## Consequences

- Platforms change and block servers. The feature will fail for some links, and the reply says why.
- Storing the result starts no paid transcription.
- file-service must be deployed before live-service: its strict request check refuses the new origin field otherwise.
- live-service now has its own settings tables and admin routes.
- Shown to work on one real public 19-second clip. Other platforms were tested with a fake downloader only.
