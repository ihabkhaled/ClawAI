# ADR-249: Highlight Studio results last 2 hours, then they are wiped for good

- Status: Accepted (2026-12-01). Built and tested; deploy state is in the QA record.
- Amends: [ADR-237](adr-237-highlight-studio.md) (retention: clips were kept 7 days).
- QA: [highlight-two-hour-results](../qa-evidence/2026-12-01-highlight-two-hour-results.md).
- Code: `apps/claw-live-service/src/modules/highlights/` (`contracts/utilities/highlight-result-retention.utility.ts`,
  `retention/services/highlight-result-wipe.service.ts`, `retention/repositories/highlight-result-wipe.repository.ts`,
  `engine/managers/highlight-job-lifecycle.manager.ts`).

## Context

Owner requirement (2026-12-01, verbatim): "results from highlights can be on server for only 2 hours to download,
otherwise they are wiped and needs to be regenerated again and pay again".

Before this: clip files lived 7 days (`clipRetentionDays`), a queued YouTube upload could pin them 72 hours longer,
and the generated text (titles, descriptions, tags, explanations, transcript, research notes, cached model replies)
stayed in the database until the whole job was purged after 90 days.

## Decision

1. **The clock starts when the job finishes** (completed, partial, failed, cancelled, or a pause that expired).
   `highlight_jobs.clips_expire_at` = finish time + the download time. While a job runs or is paused it has no
   deadline: its ready clips can be downloaded, and a pause still ends by itself when the source copy expires
   (`sourceRetentionHours`, 24 h), which then starts the 2 hours.
2. **The download time is policy data**: `resultRetentionHours`, 1 to 168 hours, default 2, edited on
   `/admin/highlights`. No env var. A job keeps the value of the **policy version it was started under**, which is
   the value the user was shown before paying; changing the policy affects new jobs only.
3. **One rule, asked everywhere.** `isHighlightResultsExpired` is true from the deadline itself on, and for good once
   `results_wiped_at` is set. Reads return no result (clips read `EXPIRED` with empty text, no research notes), text
   edits, new media links, new uploads, upload retries and automatic uploads answer 410
   `HIGHLIGHT_RESULTS_EXPIRED`, and the public media route refuses a signed link. A link is never signed past the
   deadline. None of this waits for the wipe.
4. **The wipe** (`HighlightResultWipeService`, LIVE_ROLE `api` and `all`) runs when the process starts and every
   30 s under a 60 s lock. **Worst-case delay after the deadline: about 30 s normally, about 90 s after a replica
   died holding the lock** (plus the pass itself; a stopped service wipes when it starts again). It first blanks the
   database in one transaction, then deletes the files, the job's clip folder (including files nobody recorded) and
   the Redis replay buffer. `results_wiped_at` is set only when all of that succeeded, so a failure or a restart is
   retried on the next pass, and a job that keeps failing is skipped for that pass only.
5. **Removed:** clip videos, thumbnails, caption files; titles, descriptions, tags, explanations, judge comments,
   candidate reasons, transcript, observations, signal data, research notes, research brief, work-unit inputs and
   results, cached model replies, and the text copy frozen into each upload record. The source copy, audio and frames
   are due no later than the results (the work sweeper, every 60 s, on the worker that holds that volume).
   **Kept:** the job row (source link, title of the source video, settings, the user's own note), the clip, rendition,
   asset and upload rows with their ids, statuses, times and YouTube video ids, and every money and audit row:
   usage charges, spend reservations, model-call costs, provider costs, rights attestations, tombstones.
6. **In progress at the deadline.** A download that already started finishes (the file is unlinked, the open handle
   stays readable); every new request, each byte range included, is refused. A YouTube upload sends no further chunk
   and fails with `HIGHLIGHT_RESULTS_EXPIRED`; YouTube creates no video from an incomplete upload. An upload whose
   whole file YouTube already received is only asked for its outcome. Waiting and queued uploads fail. The 72-hour
   upload pin is removed.
7. **Getting results again is a new job and a new charge.** There is no re-render, and nothing is reused between
   jobs: charge keys and model request ids carry the job id, an expired job is terminal so it cannot be resumed, a
   repeated create with the same `Idempotency-Key` returns the same (expired) job, and chat keeps no replay of a
   pick. The new job also counts toward the plan's monthly limit.
8. **People are told**: before paying (price step), while the job runs, on the job page and the job list with the time
   left and the exact local deadline, in an expired state that explains it, in the "ready" bell, email (deadline in
   UTC) and push text, and on the public page. The browser never declares results deleted on its own clock: at its
   deadline it reads the job again until the server says `resultsExpired`.

## No surprise for existing jobs

A job that finished before this shipped keeps the `clips_expire_at` it was given (7 days). At that time it is wiped
by the same rule, so its text now goes with its files instead of staying until the 90-day job purge. A job still
running when this ships finishes under the new rule (its pinned policy version has no value, so it gets 2 hours); the
user who started it saw the old wording.

## Migration and rollback

`20261201150000_highlight_result_retention` adds `highlight_jobs.results_wiped_at` and one index, and publishes a new
policy version: a copy of the active one with `resultRetentionHours: 2`, the same way
`20261201090000_highlight_vision_picks_optional` did (advisory lock, version max + 1, only when the active version
has no value). **An older live-service refuses that key** (the policy schema is strict): after rolling the image back,
roll the policy back to the previous version too (`POST /api/v1/highlights/admin/policy/rollback`), or Highlight
Studio refuses new work. The wipe cannot be undone.

`clipRetentionDays` stays in the policy type so older versions validate. It no longer sets any new deadline and is
gone from the admin editor.

## Alternatives rejected

- Rename `clipRetentionDays` to hours: older versions, which jobs are pinned to, would stop validating.
- Use the active policy at finish time: a user could pay under "2 hours" and get less.
- Wipe only files and keep the text: the owner asked for the results to be gone, and the text is a result.
- Delete the whole job row at the deadline: charges, quota counting and audit need it.

## Not covered

- Copies the user already made, and a video already published on YouTube.
- Database and volume backups keep their own retention; this does not rewrite them.
- Research evidence research-service keeps for its own runs follows that service's retention.

## Amendment 2026-12-02: 4 hours, not 2

The owner raised the time results can be downloaded from 2 to 4 hours. The number was always policy data (`resultRetentionHours`,
1 to 168), so nothing else in the design moves: the code default is now 4, and migration
`20261202160000_highlight_result_retention_four_hours` publishes a new active policy version that raises the stored value
from 2 to 4 (it never lowers a value an administrator set higher and does nothing when it already holds 4 or more). A job pins
the version it started under, so a job that finished before this change keeps its own earlier deadline; later jobs get 4
hours. The file name keeps "two-hours" because ADR numbers and links are stable. A job paused for a wallet or token pause,
and waiting YouTube uploads, now have the longer window too.
