# ADR-280: A Highlight clip can be cut again for free, and a job with no clips is refunded

Date: 2026-12-11. Status: accepted.

## Context

A clip was cut exactly once, in the shape the job asked for, with the whole picture over a blurred fill and
captions always burned in. An interrupted download started again from zero once its 10-minute link ran out. A job
that failed without one clip kept the user's money, and a picked-model charge that chat could not confirm within
auth's 15-minute hold was never collected.

## Decision

1. **Re-cut, not re-run.** `POST /highlights/clips/:id/edits` takes a new start and end, a shape (9:16, 1:1, 16:9),
   a framing (`FILL` or `FIT`) and captions on or off. The highlight worker renders it from the job's kept source.
   It calls no model and is free, so it is limited instead: one at a time per clip, three per user, ten per clip.
   The new range must overlap the clip. It is possible only while the source is still kept.
2. **FILL crops with ffmpeg only.** Twelve tiny grey frames are sampled; one crop position for the whole clip is
   the window with the most edges and movement, biased to the middle. No face or object model.
3. **Captions of a re-cut** are rebuilt from the transcript for the new range. A translated track is only shifted:
   parts the first cut did not have stay uncaptioned, because a re-cut calls no model.
4. **Downloads resume.** The media route sends a strong `ETag` (the file's SHA-256) and `Last-Modified`, honours
   `If-Range`, and an attachment link lasts 60 minutes (playback stays 10).
5. **A job that delivers zero clips is refunded in full** (owner decision 2026-12-11). A database trigger writes one
   `highlight_job_refunds` row in the transaction that sets `FAILED` when no rendition ever got a video file. The API
   role cancels what the job still owes, then calls auth `POST /internal/credit/job-refund`, which returns what the
   wallet paid for the named holds, once per hold (unique ledger key). It closes only after 20 minutes, so a late
   charge is returned too.
6. **An unconfirmed picked-model charge is owed.** The call record and a `live_owed_charges` row are written
   together; the existing collector takes the money once, and forgives it after 30 days.

## Consequences

- Cancelled jobs are not refunded. Jobs that failed before this migration are not backfilled.
- A job with at least one rendered clip is never refunded, even if the user deleted the clip.
- Daily AI tokens a failed job used are not given back.
- A collected owed pick charge bills cached input at the full rate and does not count toward daily tokens.
- auth-service must be deployed before or with live-service; until it is, a refund waits and is retried.
- Both migration changes are additive. The restricted worker role gets column grants on `highlight_clip_edits`
  only; the trigger is `SECURITY DEFINER` so the worker needs no access to the money tables.

## Alternatives rejected

- Re-running the whole job for a new shape: it charges again for work already done.
- A face-detection model for cropping: a heavy dependency for one number.
- Refunding from application code at the failure site: a crash between the status and the refund loses it.
