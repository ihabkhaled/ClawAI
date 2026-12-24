# ADR-313: Highlight clips publish on a spaced schedule, held by YouTube's own scheduler

- Status: Accepted (2026-12-22). Backend built and unit-tested on a fake Google; never run against Google, the migration
  not applied to a real database, not deployed.
- Extends: [ADR-237](adr-237-highlight-studio.md) (publishing),
  [ADR-270](adr-270-highlight-retry-style-request-visibility-and-kept-upload.md) (visibility).
- Rules: [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md),
  [rule 63](../../rules/63-docs-move-with-code.md).

## Context

A user publishes many clips at once and does not want them all to appear at the same moment. Owner decisions: space
them out; the gap between two consecutive videos is at most one hour and the server enforces it; default 30 minutes; each
clip's time can be edited; clips only. TikTok publishing comes later, in its own change.

## Decision

1. **Upload at once, let YouTube publish.** A scheduled clip is uploaded as soon as any other upload, with
   `status.privacyStatus = private` and `status.publishAt`. ClawAI runs no publishing timer and holds nothing back.
2. **Request.** Both publish routes take an optional `schedule: { startAt, gapMinutes, times?: [{ clipId, publishAt }] }`.
   A clip's time is its override, else `startAt + index * gapMinutes`, `index` counting the published clips in job order.
3. **Checked on the server, all or nothing.** Visibility `PUBLIC`; `gapMinutes` and every consecutive gap of the sorted
   times at most `youtubeScheduleMaxGapMinutes`; every consecutive gap at least one minute; the earliest time at least
   `youtubeScheduleMinLeadMinutes` ahead; neither the start nor the earliest time beyond `youtubeScheduleMaxDaysAhead`.
   Codes `HIGHLIGHT_SCHEDULE_{NEEDS_PUBLIC,GAP_TOO_LARGE,GAP_TOO_SMALL,IN_PAST,TOO_FAR}`, HTTP 400.
4. **One channel, one video a minute.** No new time may be closer than one minute to a time already pending on the same
   channel, from any request or job: `HIGHLIGHT_SCHEDULE_TIME_TAKEN` (400), nothing queued. Pending means an upload
   still to be sent (also one hidden for now) or an uploaded `PUBLIC` one; cancelled and failed ones free their time.
   The check and the write are one transaction under a PostgreSQL advisory lock on the channel, so two concurrent
   requests cannot both take a time. A retried upload whose time was taken meanwhile moves as a late one does.
5. **The maximum gap is per request only.** It exists so ClawAI does not hold a user's files for long; a scheduled
   video is held by YouTube, not by us. Gaps between different requests are therefore not limited.
6. **Frozen and idempotent.** The row stores `publish_at`, `schedule_gap_minutes` and `schedule_hash`, a fingerprint of
   the requested schedule that never changes. The same `Idempotency-Key` with another schedule (or without one) is
   `HIGHLIGHT_IDEMPOTENCY_CONFLICT`.
7. **A late upload moves, it does not burst.** When an upload's time has passed or is nearer than
   `youtubeScheduleLateLeadMinutes` (quota wait, outage, restart, retry), it moves to the later of `now + lead` and
   `latest pending time of the channel + gap`. A session already opened holds the old time, so it is dropped and a new
   one opened (counted against the quota like any session). That is allowed only while no video can exist: the last
   chunk is unsent, or it was sent and YouTube answers `308` for fewer bytes than the file (every check runs again
   before the new session gets bytes). Any other answer (gone, unreadable, unknown, all bytes held) keeps the old rules:
   never send twice, `OUTCOME_UNKNOWN` when in doubt.
8. **Hiding keeps the time.** Changing a waiting upload to `PRIVATE` or `UNLISTED` uploads it without `publishAt` and
   its view shows `publishAt: null`; the stored time and gap stay and apply again with `PUBLIC`.
9. **Shown as chosen.** A scheduled row stays `PUBLIC` while YouTube reports `private` before the time; a `private`
   report after it is recorded.
10. **Auto-upload at job finish stays unscheduled.**
11. **Provider-neutral contract.** The request, the view and the columns say `schedule` and `publishAt`, not YouTube, so
    a TikTok upload can reuse them. The settings are `youtube*` because the limits belong to the YouTube flow.

## Settings

Optional keys of the Highlight policy (ADR-272 pattern: absent means the default, never seeded, admin-editable through
`PUT /api/v1/highlights/admin/policy`). An older live-service refuses a version that carries one.

| Key                              | Default | Range     | Meaning                                                          |
| -------------------------------- | ------- | --------- | ---------------------------------------------------------------- |
| `youtubeScheduleMaxGapMinutes`   | 60      | 1 to 60   | Largest gap between two consecutive publications of one request  |
| `youtubeScheduleMinLeadMinutes`  | 15      | 2 to 1440 | How far ahead a requested or moved time must be                  |
| `youtubeScheduleLateLeadMinutes` | 5       | 1 to 1440 | Nearer than this at upload start, the time moves; capped at lead |
| `youtubeScheduleMaxDaysAhead`    | 30      | 1 to 180  | How far ahead a schedule may start                               |

The 60-minute ceiling is the owner's rule, so an administrator can only lower it. The default gap of 30 minutes is the
publish form's: the server always receives `gapMinutes` and reads no default of its own.

## Consequences and known limits

- Cancelling a clip in the middle of a batch can leave a gap larger than the maximum; nothing is moved up to fill it.
- **Rolling back to a build without this would publish queued scheduled rows at once:** it ignores `publish_at` and
  uploads them as `PUBLIC`. Cancel them, or set them to `PRIVATE`, before such a rollback.
- Only ClawAI's own rows are compared. Videos scheduled in YouTube Studio are not seen, and neither are those whose
  rows are gone (the channel was disconnected, or the job was deleted).
- A moved upload goes after the latest time of the channel, so it can land behind a batch scheduled days ahead.
- Google keeps videos uploaded by an unverified API project private; such a project's scheduled videos may never become
  public. The visibility refresh records it after the time has passed.
- Uploads are still bound by the daily caps and by the result retention window: a clip that cannot upload before its
  files are wiped fails as before.
- `PUBLISHED` still means YouTube finished processing; with `publishAt` in the future the video is not public yet, and
  the screen must say "scheduled".
- A scheduled time cannot be edited after queueing (cancel and publish again), and once uploaded only YouTube Studio
  can change it (the scopes do not allow `videos.update`).
