# ADR-329: A video is a storyboard, small paid steps and one local render

- Status: Accepted. Live and switched on for users since 2026-12-24, after its live tests passed (see "Live status"). Decision 3 was changed during the build (see "Change of decision")
- Date: 2026-12-24

## Context

A chat model can make one picture, one sound or one 4 to 8 second clip today (ADR-137, ADR-213, ADR-214, ADR-215). The owner
asked for whole videos: "make a video about X", 15 seconds when no length is given, 60 seconds at most (an admin can raise it),
with voice, music, captions and the same person across shots. Four facts shape the answer:

- No vendor makes a minute of video in one call at a price a plan credit can carry. One Omni minute costs more than a Starter month.
- A hold is swept after 15 minutes and a whole film can take longer, so a video cannot sit on one hold.
- The only place that can render is convert-worker: 2 CPU, 2 GB, `/tmp` of 512 MB inside the 2 GB, no database, no internet.
- Whatever a model writes is untrusted data (a web page or a file can steer it).

## Decision

1. **A video is a storyboard.** A model fills a strict form (`MotionSpec` for drawn video, `AssembleSpec` for the join) with
   fixed lists of scene kinds, movements, styles, shapes and sizes, and hard limits. It never writes code, a path, a link or
   ffmpeg text. Words reach ffmpeg only through files. Code checks the storyboard before any money moves, and it is kept so
   "make scene 2 shorter" redoes one scene.
2. **Filmed first.** "Make a video about X" is a filmed video (owner decision 2026-12-24): Grok first, Google Omni when the
   user asks for best quality, then a drawn scene when a vendor fails. The vendor order is a fixed ladder in code (`FILM_LADDER_NORMAL`: Grok 1.5 Lite then Omni 1.2; `FILM_LADDER_BEST`: Omni 1.2 then Grok 1.5), not an admin list; a dearer vendor than the one quoted is never used, the scene is drawn instead. A drawn (motion)
   video is the second kind: on request, for Free (one 15 second video a month), and when filming fails or credit runs out.
3. **Small paid steps.** Every generated video, even one 5 second clip, is one video project with one path and one payer.
   The quote is the highest it can cost (each shot is priced on the first vendor of the ladder, and a dearer vendor is never
   used); the user sees it, and presses Start when it is above `media.video.confirmAboveCents` (seed 100 cents), a cheaper
   video starts at once. **Nothing is charged at Start.** Each paid step (shot, voice, song, picture) holds its own money when it
   begins and settles it when its bytes are stored, or releases it when there are none; the request id of a shot hold is
   `video-shot:<shot id>:<rung>:<remakes>`. No hold spans two steps, and a step must fit inside one hold
   (`stepFitsHold`, `media.video.shotTimeoutMinutes` at most 9 against the 15 minute sweep). A step is stored when it is done
   and never bought twice after a restart. A price is per size (`videoPriceKey(model, height)`); a size with no row bills at
   the family's dearest row and only a model outside every family is refused, never free. Money is integer micro-dollars, with
   the admin margin (`auth.mediaMarginBps`, added in auth-service only) on filmed video, music and pictures, not on voice.
4. **One local render.** Drawing and joining run in convert-worker, reached only through file-service (the only caller of the
   worker, ADR-317). One scene per worker job, then one job that only joins small clips, so a whole film never sits in `/tmp`.
   One render at a time, and a waiting user conversion goes before the next scene. Frames are never written to disk. Render
   time has no vendor bill and is not charged. Limits live in `convert.*` settings sent with the job.
5. **Every byte is scanned** (rule 73): vendor clips, drawn frames and joined output pass the upload scan before they are stored.
   Vendor clips come only from known https hosts with size and time limits, and never from a private address unless the
   download host is the admin's own configured base host of that vendor (Veo only today).
6. **Honest labels.** The card says it was made by AI, says what size the source really was, and tells the user when a
   shot became a drawn scene. SynthID and similar marks are kept. Hard refusals with no setting: sexual content with minors and
   sexual content of real people; the vendors' own filters decide the rest. **Gate status:** for a video project the storyboard
   text is screened by a yes-or-no question to the media judge before any price or vendor call (`screenRefusal` in
   `video-project-create.service.ts`; a blocked story is refused `UNSAFE`, an unreachable judge is refused
   `SCREEN_UNAVAILABLE`, so it fails closed). The shared gate for pictures and single clips is built in
   `apps/claw-image-service/src/modules/content-safety` (rule 78 item 10); a picture of a drawn scene calls it again with its own
   prompt before any hold. Voice and music are not covered by it.

## Options not taken

- **One long vendor call.** No vendor offers it at an affordable price; one failure loses everything; the hold would expire.
- **HTML rendered in Chromium.** Hundreds of MB of RAM and a large attack surface on a 2 GB worker.
- **Remotion.** A paid licence (at least 100 dollars a month for this use);
- **A model writes ffmpeg or Python.** Unsafe, and fails often.
- **One hold, or one charge with a refund, for the whole film.** The sweeper reclaims a hold at 15 minutes, so a film cannot sit
  on one hold. The first draft of this ADR chose a charge at the start with the unused part given back; see "Change of decision".
- **Drawn first.** The owner chose filmed first.

## Consequences

- The quality of a drawn video depends on the designed styles; at least six ship (clean, bold, night, paper, neon, story),
  and right-to-left and CJK text are tested, not hoped for.
- Render time and peak memory are not measured yet. Stop and do not ship 1080p drawn output until a run in the production
  container stays under 1.5 GB including `/tmp`. Any output over 50 MB is refused.
- A daily count of clips from the rate-limited vendor (Google) is the admin setting `media.video.vendorClipsPerDay` (seed 36);
  when it is reached that rung is skipped. Going on through OpenRouter past that count is **not built** (the OpenRouter clip
  switch `media.openrouterVideo.enabled` belongs to the single-clip path and is off). Vendor observation: Google's limit
  of about 40 Omni requests a day is from the research file, not measured.
- A new scene kind, movement or style is a change to the form, the drawing code, the tests and the skill
  `add-a-motion-scene-or-style.md`, never a new field a model can fill with free text.
- Extends ADR-137, 213, 214, 215, 286 and 317. Rule 78 is the standing form of this decision.

## Change of decision (2026-12-24)

The first draft said: charge at the start for the highest cost, give the unused part back, never use per-step holds because the
sweeper reclaims a hold after 15 minutes. The build did the opposite and this ADR now records it: **each paid step holds and settles
its own money**. What makes it safe is in the code: a step is short and must fit inside one hold (`stepFitsHold`), a settle that
arrives after the sweep is booked in `credit_late_settles`, and a finished step is settled at once, so Stop keeps and pays exactly
what was made. A refund exists only for "we gave no file" (`internal/credit/job-refund`, reason NO_FILE). The builders did not write
down why they changed the plan; the effects above are what the code does. No `video-allowance` and no `VIDEO_STUDIO` surface exists.

## Drawn-scene pictures (2026-12-24)

A plain text scene of a drawn video gets one generated picture, at most `media.video.maxPicturesPerVideo` (default 4). Each is a
small paid step of its own (`video-picture:<row id>`), made by the image module's execution path (content gate, hold, vendor,
scan and store). The model is fixed (`grok-imagine-image`) so that quote, hold and charge are the same number; a picture whose
price rose above the quote is not bought. A picture that cannot be made never fails the video. Built, not run against a vendor.

## Built status

Built and switched off (2026-12-24, never run end to end, not tried with a real vendor yet): the `MotionSpec` and `AssembleSpec`
schemas, the convert-worker `motion` and `assemble` engines, file-service `compose`, the video project tables and runner in
image-service, the storyboard writer and the dispatch in chat-service (the chat tool that starts a video is `generate_video`; there is
no `make_video`), sized price keys, and the media settings group. The feature is OFF by `media.video.projectsEnabled` and
`file.compose.enabled` (both seeded off) and the public page answers 404 until the live proof, the marketing page, plans page and
billing texts are in. Details and known gaps: [the product spec](../02-business-product/video-voice-and-vendor-tools-spec.md).

## Live status (2026-12-24, v1.334.1)

The "Built status" above is the state before the first live test and is kept as history.

- Owner's rule: long videos go on for users once their live test passes. They passed, so `media.video.projectsEnabled` is on in production.
- Tested: a filmed Egyptian Arabic video of two scenes with voice and captions (10 s, 720p, $0.36, made in 66 s), a filmed 480p one (6 s,
  $0.144), a drawn one of 15 s, and the Free plan's one drawn video of 15 s (made in 43 s).
- Switching it off stops only new videos, starts and retries. Finished ones stay readable and a running one finishes. Until the fix that
  follows v1.334.1, switching it off also hid finished videos.
- Known fault at that date: a plain request for one 5 second clip was made as two scenes of 6 seconds.
