# ADR-260: Pick one of my YouTube videos, a dedicated "could not confirm" message, and auto-upload chosen at creation for an own YouTube link

- Status: Accepted (2026-12-03); amended 2026-12-05 (past live streams in the picker, last section)
- Amends: [ADR-258](adr-258-highlight-clips-of-your-own-youtube-video-may-be-uploaded.md) (the probe and wizard keep
  `SOURCE_IS_YOUTUBE`; "not covered: auto-upload chosen at creation"; a failed lookup says "not available right now")

## Context

ADR-258 let a user upload the clips of a video on their OWN connected YouTube channel from the finished job page. Three
follow-ups were decided by the owner on 2026-12-03:

1. When the ownership check fails because Google could not be reached or answered an error, the user saw "YouTube upload is
   not available right now" (the reused `HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED`). That is wrong: nothing is switched off.
2. YouTube blocks our datacenter address for many links, and a user with a connected channel has to find and paste the
   address of their own video. The channel's own list is a better way in.
3. The wizard's auto-upload checkbox never appeared for a YouTube link (the probe answered `SOURCE_IS_YOUTUBE` for every
   YouTube address), so a user could not choose "upload when ready" at creation for their own video.

## Decision

- **A dedicated code for an unanswered check.** New additive `HighlightErrorCode.HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED`
  (422, translated in all 13 locales: "We could not confirm that this video is on your connected YouTube channel. Please try
  again in a few minutes."). `HighlightSourceOwnershipService` throws it for every failed lookup (Google unreachable, 5xx,
  quota, unreadable answer, an unusable token); admission (single clip, upload-all), retry and the auto-upload enqueue get it
  as the error, and the uploader's pre-send checks still wait and retry (they never fail the upload for this reason). A token
  Google refuses keeps `HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED`; a definite mismatch keeps `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED`.
- **Channel picker.** `GET /api/v1/highlights/youtube/videos?accountId&cursor` lists one page (25) of the connected
  channel's own uploads for the wizard's step 1: `channels.list` (`part=contentDetails`, `mine=true`) names the uploads
  playlist of the TOKEN's own channel, `playlistItems.list` (`part=snippet`) reads one page, `videos.list`
  (`part=contentDetails,snippet`) gives each length and owner: about 3 quota units a page, with the channel's
  `youtube.readonly` token. Rules:
  - The playlist is never taken from the request; the cursor is only Google's page token (bounded pattern). A video the API
    does not return as the channel's own is left out, and a token whose channel is not the stored one is treated like a
    refused token. The ownership check at upload time still stands.
  - Owner-scoped: `accountId` is looked up with the caller's id (a foreign id is the same 404 as a missing one); without it
    the caller's first channel is used. No channel: `HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND`. A refused grant:
    `HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED`. Any other failure: `HIGHLIGHT_YOUTUBE_FAILED` (the picker says "could not be loaded").
  - **Nothing is stored** (ids and titles are passed through, never logged, never cached by the server), so the 30-day rule
    for YouTube API data has nothing to age out. The browser drops its copy when the picker closes (`gcTime: 0`).
  - Gate: new work (`HighlightAccessService.requireNewWork`, listed as `NEW_WORK` in `access/__tests__/route-gates.spec.ts`):
    it is part of starting a job and spends Google quota, so it follows the same rule as the probe. Throttled 30 per minute.
  - The wizard shows "Pick one of my YouTube videos" only with an ACTIVE connected channel. A row shows the title and length
    (no remote image) and "Open in YouTube Studio" (`https://studio.youtube.com/video/<id>/edit`) so the owner can download
    the original and use the upload tab when YouTube blocks our server. Choosing a row fills the link field with the watch
    address and runs the normal link check: the link path is unchanged, "Upload the file instead" still applies.
- **Creation-time auto-upload for an own YouTube link.** The probe and the job-creation check ask the publishing package
  about a YouTube link with the own-channel rule (`ownJob: true`, the rule the finished-job view already used): `AVAILABLE`
  when the user has a working connected channel (and the platform's switches are open), else `SOURCE_IS_YOUTUBE`.
  `highlightAutoUploadError` refuses a YouTube link only on `SOURCE_IS_YOUTUBE`; every other check (rights attestation, the
  three declarations, the caller's own ACTIVE channel, policy switches) is unchanged, and non-YouTube sources are asked
  exactly as before. When the job finishes, `HighlightPublicationAutoService.enqueue` runs the ownership proof (ADR-258): on a
  definite no it uploads nothing and stores the reason on the job; a lookup that cannot be made throws, so the finished
  delivery tries again (as before). At most 5 clips per job, only clips that passed every check; the visibility is the one the
  user chose for the job ([ADR-270](adr-270-highlight-retry-style-request-visibility-and-kept-upload.md)).
- **A stored note, no new text.** Additive nullable column `highlight_jobs.auto_upload_note` (migration `20261203110000`, no
  backfill, API role writes only) holds the error code (`HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED`, or `..._SOURCE_FORBIDDEN` for
  the host-only edge). `HighlightJobDetail.autoUploadNote` (optional) carries it only when it is a known error code, and the
  finished job page shows the code's existing message (`HighlightAutoUploadNote`).

## Consequences

- Money: none. No new charge; no billing path touched. Quota: the picker costs about 3 Google quota units a page, only when
  the user opens it; auto-upload at creation costs the same single `videos.list` per job and channel as ADR-258.
- The probe now sends a YouTube link through the publishing package (the user may see the checkbox); when the package is
  missing or fails, a YouTube link stays `SOURCE_IS_YOUTUBE` (no checkbox on a guess).
- A user who ticks auto-upload on someone else's video learns it on the job page (the existing "not on your channel"
  sentence), after the job ran. The wizard does not pre-check ownership (it would cost a Google call per link check).
- The step-1 channel list is read on step 1 as well (one cheap database read).
- Not covered: picking a video of a channel the user manages but did not connect; thumbnails; searching the channel.

## Tests

`youtube/__tests__/highlight-youtube-own-videos.spec.ts` (fake Google over HTTP: paging, own-channel playlist only, deleted
and foreign videos left out, live length, foreign/revoked/no account, refused token, each Google step failing, bad query,
feature access, no ids in logs, nothing stored), `highlight-youtube-length.spec.ts`; `highlight-youtube-own-source.spec.ts`
(the new code in admission, retry, auto-upload and the pre-send wait; the stored note; availability);
`jobs/__tests__/highlight-own-youtube-auto-upload.spec.ts` (creation check, job view note); `media/__tests__/highlight-probe-route.spec.ts`;
`access/__tests__/route-gates.spec.ts`. Frontend: `highlight-own-video-picker.test.tsx`, `use-highlight-own-video-picker.test.tsx`,
`use-highlight-source-step.test.tsx` (`pickVideo`), `highlight-own-youtube-auto-upload.test.tsx`, `highlight-own-youtube.test.tsx`
(13 locales).

## Amendment 2026-12-05: past live streams in the picker

**Context.** The owner saw videos and Shorts in the picker but none of the channel's past live streams. The code filtered
nothing by type. Google's documentation for `playlistItems.list` and for the uploads playlist says nothing about whether
finished live streams are in it, and no real call was made to find out (they could also sit on later pages).

**Decision.**

- A second list and a second tab, "Live streams": `GET /api/v1/highlights/youtube/live-streams?accountId&cursor`, same
  response shape, same owner scoping, gate (NEW_WORK), query validation and throttle (30 per minute, its own bucket).
- Official API only: `channels.list` (`contentDetails`, `mine`: the token's channel must be the stored one) ->
  `liveBroadcasts.list` (`part=id`, `broadcastStatus=completed`, 25 per page) -> `videos.list`
  (`contentDetails,snippet,status`, partial response without descriptions). A broadcast and its video share one id.
  `mine=true` is deliberately NOT sent: Google allows exactly one of `broadcastStatus`, `id` and `mine`, and
  `broadcastStatus` is already scoped to the authorised user. The default `broadcastType` (`event`) is kept.
- Scope: `youtube.readonly`, already requested; Google lists it for `liveBroadcasts.list`. No new scope, no reconnect.
- Offered only when `videos.list` returns the video for the stored channel, `uploadStatus` is `processed` and it has a
  length; each id once per page, and the browser shows an id once across pages. A long stream is listed with its length
  and the normal link check applies the length limit.
- A channel that cannot stream live (403 `liveStreamingNotEnabled`) is a 200 with no items and
  `liveStreamingNotEnabled: true`; the tab says so. Any other failure is the same error as the video list, in the live tab
  only. The video list never calls the live API.
- Quota: 3 units a page (1 + 1 + 1), only when the user opens the tab. Nothing is stored or logged.

**Consequences.** A past stream that the uploads playlist also carries appears in both tabs. A persistent "Stream now"
broadcast of the old workflow is not returned (Google says that type returns nothing). Not verified against real Google.

**Tests.** `youtube/__tests__/highlight-youtube-own-live-streams.spec.ts` (fake Google over HTTP),
`access/__tests__/route-gates.spec.ts`, and the two frontend picker specs.
