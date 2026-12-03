# ADR-258: Clips of a YouTube video on the user's own channel may be uploaded

- Status: Accepted (2026-12-02)
- Amends: [ADR-237](adr-237-highlight-studio.md) ("a YouTube-link source is never uploaded")
- Amended by: [ADR-260](adr-260-highlight-own-video-picker-and-creation-time-auto-upload.md) (a failed lookup has its own code
  `HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED`; the probe and the job-creation check now answer `AVAILABLE` for a YouTube link
  with a connected channel, so auto-upload can be chosen at creation; own-video picker)

## Context

Owner decision (2026-12-02): a user who runs Highlight Studio on a video that is on their OWN connected YouTube channel must
be able to upload its clips from the finished job page with the existing "Upload all to YouTube" button. Clips of anyone
else's YouTube video stay refused. Until now every YouTube-link source was refused in every path (`isHighlightYoutubeSource`:
admission, auto-upload, upload check, retry, the uploader's pre-send checks), and the job view answered
`SOURCE_IS_YOUTUBE`, so the button never appeared.

## Decision

- **Ownership is proven by YouTube, never by trust.** For a YouTube-link job the API asks the Data API `videos.list`
  (`part=snippet`, `id=<video id>`, quota 1) with the access token of the channel the upload is for (scope
  `youtube.readonly`, already granted) and requires `snippet.channelId` to equal that account's channel id. The id comes from
  the job's stored canonical watch address. Only a boolean is logged, never the video id or the address.
- **Three outcomes, never a silent allow.** Owned: the upload goes on. A definite no (another channel, a video YouTube does
  not list for this token, an address with no video id): `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED` (new, 422). A lookup that could
  not be made: `HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED` ("not available right now"; since ADR-260 it is
  `HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED`, "we could not confirm..."), or `HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED` when the
  token is refused. The uploader's checks treat a failed lookup like any unreadable answer: the upload waits, it never passes.
  A source stored under another platform but with a YouTube host is still `HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN`.
- **One rule in every path**: single-clip and upload-all admission, retry and visibility, auto-upload enqueue, and the
  uploader's pre-send checks all call `HighlightSourceOwnershipService`. A source that is not a YouTube link behaves as before.
- **The proof is recorded once.** Additive nullable column `highlight_jobs.source_channel_id` (migration
  `20261202170000`, no backfill) is set when ownership is verified. The pre-send checks pass for a YouTube-link job when it
  equals the account's channel id, so Google is not asked before every chunk; a null (or another channel's id) is checked again.
  Only the API writes it; the worker role needs no grant.
- **Availability.** The job view (`ownJob: true`) answers `AVAILABLE` for a YouTube-link job when the user has at least one
  ACTIVE connected channel and uploads are otherwise open; with none it stays `SOURCE_IS_YOUTUBE`, and the page shows one line
  linking to `/highlights?panel=youtube`. ~~The probe and the wizard keep `SOURCE_IS_YOUTUBE` for a YouTube link: there is no
  auto-upload checkbox at creation (out of scope).~~ Superseded by ADR-260: the probe asks with the same own-channel rule.

## Consequences

- Cost: one `videos.list` (quota 1) per job and channel, then none. The shared project quota is unchanged in practice.
- The old message "Clips from a YouTube video are never uploaded" is now reached only by the rare host-only case.
- A user whose own channel owns a video uploaded by someone else's account (a brand account, a shared channel) is answered
  by the channel id, which is what YouTube names as the owner.
- Not covered: a video of another user's channel that the user manages. (Auto-upload chosen at creation: ADR-260.)

## Tests

`youtube/__tests__/highlight-youtube-own-source.spec.ts` (fake Google): owned, someone else's, unlisted, lookup failure,
no token, no channel, non-YouTube unchanged, pre-send check with and without the stored proof, auto-upload, log content.
Frontend: `highlight-own-youtube.test.tsx` (the line, the error sentence, 13 locales).
