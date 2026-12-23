# ADR-314: Highlight clips post to TikTok on a schedule ClawAI keeps itself

- Status: Accepted (2026-12-22). Backend and web pages built and tested on a fake TikTok. **Never run against TikTok**; the migration
  was applied only to a throwaway local Postgres (no schema drift), not checked in a browser.
- Extends: [ADR-237](adr-237-highlight-studio.md) (publishing),
  [ADR-249](adr-249-highlight-results-last-two-hours.md) (result wipe),
  [ADR-313](adr-313-highlight-spaced-scheduled-publishing.md) (spaced scheduling).
- Rules: [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).
- Runbook: [TikTok setup](../11-runbooks/runbook-tiktok-publish-setup.md).

## Context

The owner wants clips posted to TikTok as well, spaced like the YouTube ones: a start time plus a gap (30 minutes by
default), each time editable, never more than an hour between two videos, and no way around that on the server. Unlike
YouTube, TikTok has no scheduler, so ClawAI has to keep each clip and post it at its time.

Facts from TikTok's developer documentation, read 2026-12-22:

- OAuth v2, scopes `user.info.basic` and `video.publish`; access token 2 hours; the refresh token rotates on refresh.
- `POST /v2/post/publish/video/init/` (6 a minute per token), then `status/fetch/`; `creator_info/query/` first.
- Server-held videos must use `PULL_FROM_URL`: a verified domain, HTTPS, no redirects, reachable for an hour.
- About 15 API posts per account per 24 hours.
- An app TikTok has not audited may only post `SELF_ONLY` (private accounts, 5 users a day).
- The audit requires: the nickname shown before posting; a privacy choice with no default, from TikTok's options;
  comment, duet and stitch off by default and unavailable when the creator has them off; a commercial content
  disclosure (branded content cannot be private); explicit consent; the creator's maximum duration; an editable title.

## Decision

1. **Clips only**, under the same Highlight gates, ownership and rights checks as a YouTube upload. A YouTube-link source
   may be posted only by a user whose connected YouTube channel owns the video (ADR-258); TikTok itself proves nothing
   about that, so without a connected channel it is refused.
2. **`PULL_FROM_URL` only.** TikTok's sharing guidelines require it for videos held on a server, so there is no chunked
   upload path. The address is `https://<CLAW_HOSTNAME>/api/v1/highlights/media/tt.<claims>.<hmac>`: signed with a key
   derived from `JWT_SECRET` for one post and one attempt, expiring (`tiktokPullUrlMinutes`), dead as soon as the post is
   finished. It goes through the media route, so nginx and the service already keep the token out of the logs.
3. **The held file is a hard link** to the rendered clip, in `clips/.tiktok-holds/<postId>.mp4` (copied if the volume
   refuses links). The result wipe and a re-render remove or replace the clip's name, never these bytes, so neither had to
   change. The leading dot keeps every sweeper from reading the folder as a job. A clip on TikTok was rendered from a
   source that passed rule 73; no user bytes enter here.
4. **Never held for ever.** The held file goes when the post is published, failed or cancelled, when the account is
   disconnected, after `tiktokScheduleMaxHoldHours` at the latest, and (orphan sweep) when the job or the account is
   deleted. After `PUBLISHED`, only the files of the rendition TikTok held are deleted, and only while that rendition
   still points at the held video (a newer re-cut is left alone). They stay while another TikTok post or a YouTube upload
   of that rendition waits, or a failed or unknown upload can still be retried. The clip reads as expired only when it has
   no other finished or coming file.
5. **The 60-minute rule is per TikTok account, across requests.** Under a PostgreSQL advisory lock on the TikTok account:
   gaps inside a request are at most `tiktokScheduleMaxGapMinutes`, and the request's first time is at most that far
   after now or after the account's last waiting post. One planner keeps the queue legal after a cancel (the gap closes),
   after an outage (the whole queue moves later: no burst) and at the daily cap (extra clips go to the next day at the same
   pace, the one accepted exception to the 60 minutes). The daily cap and the one-minute spacing read a send history of
   their own (`highlight_tiktok_sends`: a hash of the TikTok account id and the time), so deleting a job, the account or
   the user resets neither. It names no user and is pruned after 24 hours, so it needs no purge of its own. A call TikTok
   refused outright is removed from it.
6. **Never twice.** A post is claimed with a lease and a generation; the row records that TikTok is being asked before it
   is asked. Only a definite refusal (retryable codes, or a `FAILED` status for `internal` / `video_pull_failed`) allows
   another try, at most `tiktokMaxPostAttempts`. No answer, a 5xx or a dead holder is `OUTCOME_UNKNOWN`: never resent.
   The write before the call also requires that the clip is not deleted and the job is not being deleted, and deleting
   either cancels its unsent posts at once. Every claim and every call reads the time again, not the tick's start.
7. **Checked twice.** Creator options, privacy, audit state and duration are checked when queued and again when sent; the
   user's access too. A closed gate (feature, kill switch, app off) holds the queue, also when it closes while a send
   is being prepared: the post waits and is never failed for it.
8. **Off by default.** An administrator enters the TikTok app (client key, sealed client secret), switches it on, and
   marks it audited only after TikTok's Content Posting API audit (not the app review). Until then only `SELF_ONLY` is
   accepted, and a public post that TikTok still refuses as unaudited turns the switch off again by itself.
9. **One refresh at a time**, per process by one shared promise and across replicas by a short database lease; the
   rotated refresh token is stored before the access token is used. A lost answer to a refresh can cost the grant (the
   user reconnects): TikTok gives no way to repeat it.
10. **Reused from YouTube:** the bounded HTTP client, the sealer, the sign-in state table (hashed with a `tiktok:`
    prefix), the schedule rules, the account status and app state enums. TikTok has no PKCE for web apps.

## Settings

Optional keys of the Highlight policy (absent means the default).

| Key                              | Default | Range       | Meaning                                                 |
| -------------------------------- | ------- | ----------- | ------------------------------------------------------- |
| `tiktokScheduleMaxGapMinutes`    | 60      | 1 to 60     | Largest gap, and the furthest the first post may be     |
| `tiktokDefaultGapMinutes`        | 30      | 1 to 60     | The form's starting gap                                 |
| `tiktokScheduleMaxHoldHours`     | 96      | 1 to 168    | Longest a clip is held for TikTok                       |
| `tiktokScheduleLateGraceMinutes` | 5       | 1 to 60     | Later than this, the queue moves instead of catching up |
| `tiktokDailyPostsPerAccount`     | 15      | 1 to 15     | Posts per account in any 24 hours                       |
| `tiktokMaxAccountsPerUser`       | 3       | 1 to 20     | Connected TikTok accounts                               |
| `tiktokMaxPendingPostsPerUser`   | 60      | 1 to 1000   | Waiting posts of one user                               |
| `tiktokMaxHeldBytes`             | 20 GiB  | disk bounds | Bytes held for one user                                 |
| `tiktokPullUrlMinutes`           | 120     | 60 to 360   | Life of the download address                            |
| `tiktokMaxPostAttempts`          | 3       | 1 to 10     | Tries after a definite refusal                          |
| `tiktokProcessingTimeoutHours`   | 6       | 1 to 48     | No final status after this: `OUTCOME_UNKNOWN`           |
| `tiktokRetryDelayMinutes`        | 5       | 1 to 60     | Wait before a retry                                     |

## Consequences

- A post TikTok already received is not undone by deleting the clip or job.
- The edge answers a throttled media request from its own location (`@claw_429_media`), because the server-wide 429
  page would log the path, which is the token.
- Posting stops while ClawAI is down; afterwards the queue resumes at the same pace, later.
- A post TikTok is still moderating may show `PUBLISHED` without a public post id.
- There is no retry button: a failed clip is queued again while its results live; after that it is gone.
- No notification or live event for TikTok posts yet: the page asks `GET /highlights/tiktok/posts`.
- Rolling back to a build without this leaves the queue in place and posts nothing.

## Trade-off: the audited switch turns itself off (2026-12-23)

- **Chosen:** one `unaudited_client_can_only_post_to_private_accounts` answer switches `audited` off for everybody.
- **Instead of:** leaving it on and failing each post, which offers every user a choice that cannot work.
- **Cost:** if TikTok ever sends that answer by mistake, an administrator must switch it on again; the log says so.
- **Whole short videos:** a clip that is the user's complete video is not refused as an advert. The quality floor still
  applies, so a weak promo can still give no clip.

## Rejected

- **`FILE_UPLOAD`**: TikTok's guidelines keep it for files on the user's own device.
- **Teaching the result wipe to skip scheduled clips**: it would change the one rule for how long results live, for every
  reader of a clip. A hard link keeps only the bytes TikTok needs.
- **A generic "publisher" shared with YouTube**: the two flows differ where it matters (who keeps the time, when the file
  is needed, what may be retried).
