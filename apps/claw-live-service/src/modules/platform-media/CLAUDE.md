# Platform media hand-back (`modules/platform-media`, 2026-12-22)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

`POST internal/platform-media/deliver` (service token): `{ userId, url, format: mp3|m4a|mp4, rightsConfirmed, language }`
returns `{ ok, fileId, provenance, summarySource }` or `{ ok: false, code, limit, message }` (13 locales).
Owner decision 2026-12-22: ON by default, short and small, may be charged in tokens (the caller's model writes the
summary from `summarySource`; no daily file slot, no new money code here).

- Reuses `modules/media-links` (ADR-271) for registry, egress guard, yt-dlp, scan and store. No cookies, proxies of
  others, or the paid fetch of ADR-302. `chatMediaLinksEnabled` and `youtubeDownloadEnabled` also switch this off.
- Order: switches and rights, registry, quota, length (before download), download, scan, ffmpeg, ffprobe of the
  result (streams, length, size), store (file-service scans again).
- Stored through file-service's `store-generated-audio` / `-video` (`clients/`), never `upload-internal`: that one
  starts a transcription or video analysis on the user's credit. The file keeps no transcript; `summarySource` has the text.
- file-service accepts `provenance` in both store bodies and `audio/mp4` for sound, and marks the row as not read, so a later
  message cannot start a paid job on it. The route decides that: there is no flag to send. Deploy file-service first; an older
  one refuses these bodies and the hand-back answers `UNAVAILABLE`.
- A caller that leaves before the store finishes gets nothing stored: the text is read first, a late file is removed.
- The download folder is made with `createScratchDirectory`; what a crash left behind is removed at the next start.
- Over a limit: refused with the number (size, length, daily storage), never cut.
- "Cut short" is judged against the asked track: the sound's own length for audio. When the header does not give it
  (Matroska, live-muxed WebM) ffmpeg plays the track and counts. A source that stops early is still refused.
- Provenance: `provenance` in the answer and a `comment=claw:origin=platform;...` tag in every output; the source
  tags are dropped. It is also sent with the store request (`mediaLinkProvenance`, shared with the chat link fetch); file-service keeps it on
  the file and every derivative.
- Limits and switches: `modules/tunable-settings/settings/platform-media.settings.ts`, stored and admin-editable. A change
  counts from the next request.
