# ADR-254: A Highlight job can start from a video file the user uploads

- Status: Accepted (2026-12-02). Built and tested; deploy state is in the QA record.
- **Amended by [ADR-259](adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md) (2026-12-03):** the check
  described in decision 4 and in "Not chosen" no longer runs in the API container. The API only queues it; the isolated
  worker scans the file with ClamAV, then probes it. The upload cap was also never above what ClamAV can scan (2 GiB - 3), until
  [ADR-272](adr-272-highlight-big-uploads-are-scanned-in-windows-and-more-limits-are-settings.md) (2026-12-04) scanned bigger files in windows.
- Amends: [ADR-237](adr-237-highlight-studio.md) (the source was always a link) and
  [ADR-247](adr-247-highlight-speech-pieces-and-forced-cuts.md) (nothing changes after ACQUIRE).
- QA: [highlight-video-file-source](../qa-evidence/2026-12-02-highlight-video-file-source.md).
- Code: `apps/claw-live-service/src/modules/highlights/upload/`, `media/services/highlight-upload-source.service.ts`
  (the worker's read side), `media/services/highlight-{preflight,acquire}-stage.service.ts`,
  `jobs/` (quote, new-job, job view), `retention/` (job and account purge), `policy/`; frontend
  `components/highlights/highlight-upload-panel.tsx`, `hooks/highlights/use-highlight-upload.ts`.

> **Amended 2026-12-04 by [ADR-270](adr-270-highlight-retry-style-request-visibility-and-kept-upload.md):** decision 7.
> The file stays until its job ends; an unsuccessful job keeps it 24 hours by default for a retry.

## Context

YouTube blocks our datacenter address ("bot check", seen in production logs). The owner decided (2026-12-02) that we
do not get around it: no cookies, no proxies, no PO tokens, no account pools. Two fixes: the link path stays
best-effort with a clear message (track Y), and the user can give us the video itself. This record is the second.
It works for Free and every plan; the rest of the wizard (judges, clips, price, start, rights) is unchanged.

## Decision

1. **Two ways in, one token.** Step 1 offers "Video link" and "Upload a file". An upload ends in the same signed,
   user-bound, 10-minute token a link check returns (`h1.` HMAC with the key derived from `JWT_SECRET`), now with an
   optional `upload: { uploadId, sizeBytes }` claim. Estimate, create and rights read it through the unchanged probe
   port; the only branch is `HighlightQuoteService.checkSource` (a file has no platform to deny; the file switch and
   the file's state are checked instead). The token's `sourceIdentity` is the file's **sha256**, its title is
   `null`: **a file name is never read, stored, logged, shown by the server or put in a prompt**. The browser shows
   the name to its owner only.
2. **Routes** (`/highlights/uploads`, API role): `POST` create, `POST :id/chunks/:index` (raw
   `application/octet-stream`, exactly 4 MiB except the last), `POST :id/complete` (202, the check runs in the
   background), `GET :id` (status, resume list, a fresh token while READY), `DELETE :id`. Create and complete are new
   work and call `requireNewWork`; a chunk, a status and a cancel are the owner's own (a foreign or malformed id is a
   404, the same answer as an unknown one) and only need the platform switches. Created, the file is a sparse
   `upload.part`; each chunk is written at its offset and recorded with one atomic `set_bit` on `received`, so chunks
   may arrive in any order, in parallel, and a replay of a stored chunk changes nothing. A client resumes by reading
   `receivedChunks`.
3. **Limits.** One active upload per user (a repeated create for the same file, same size and extension, that has received nothing yet
   answers the same upload, so a lost answer is not a lockout; an idle one, more than 2 minutes without a chunk, or a checked file no job
   took, is replaced by the next create); a daily cap of `max(5, 3 x plan.jobsPerDay)` creates counted from the table
   (cancelled and refused ones count, rows are kept 3 days); a size cap `min(policy.maxUploadBytes ?? 4 GiB,
policy.maxSourceBytes)`; the declared sizes of open uploads must fit `diskBudgetBytes` and the volume's free space;
   throttles per route; the plan's `maxSourceSeconds` at complete.
4. **The check** (API role, on complete). After the last chunk the file is renamed to `source.bin` and probed with
   the bounded media tool, whose argv always carries `-protocol_whitelist file` and the format whitelist (so a
   playlist, concat file, image, archive or text with a video's name is refused before anything is opened). Then: an
   MP4/MOV or Matroska/WebM container only (`mpegts`, `flv`, `wav` are refused although the worker can read them), a
   video stream (audio-less is accepted: SCAN, TRANSCRIBE and RENDER already handle it), a claimed length the bytes
   can hold (>= 500 bytes a second, before any decode), `highlightSourceFileError` with the plan's length and the
   policy's height (`HIGHLIGHT_SOURCE_TOO_LONG`, `_TOO_LARGE`, decoder-bomb limits on pixels and frame rate), and the
   sha256. A refused file is deleted at once and only its code is kept.
5. **Where the bytes live.** A new volume `highlight-upload-data` at `/var/lib/claw-highlights/uploads`, written by
   the API container and mounted **read-only** in the worker. The worker never writes, moves or deletes an upload.
   Production's API container had no work volume, and sharing one would give the API a folder the decoders write to;
   this keeps both containers' trust as they were. Development has one container and the same path.
6. **ACQUIRE for an upload** (`job.sourceKind = UPLOAD`, `sourceUploadId`): no download tool, no network. PREFLIGHT
   checks the file is still there (or its copy already is the SOURCE asset) and reserves disk from its real size.
   ACQUIRE probes the upload again with the plan and policy limits, copies it into `work/<jobId>/source.<ext>` (the
   extension comes from the container, never the name) while hashing it, **refuses a file whose sha256 is not the
   identity the API signed** (it opens the source without following links), registers the SOURCE asset (counted in
   the disk budget like a download) and goes on. `upload:<id>` is never a watch URL, so the download tool would
   refuse it too.
7. **Removal.** The API's `HighlightUploadSweeperService` (every 60 s, api and all roles, every step idempotent):
   an upload untouched for 1 hour, and a checked file no job took in 1 hour, is dropped; a check that died with its
   process is refused after 15 minutes; the file of an upload whose job copied it (SOURCE asset live) or ended is
   removed; a folder with no row is removed once it is an hour old; rows are deleted after 3 days. Job deletion and the
   90-day purge also remove the file (`HighlightJobPurgeService` asks the upload port), and the `user.deleted` purge
   removes every upload of the account (`HighlightUserPurgeService`, which throws, so the broker redelivers, when
   one cannot be removed). The job's own copy goes with the job, as before (source retention, the result wipe).
8. **Contracts, all additive.** New enums `HighlightSourceKind` and `HighlightUploadStatus`, new codes
   `HIGHLIGHT_FILE_SOURCE_DISABLED`, `HIGHLIGHT_DAILY_UPLOAD_LIMIT`, `HIGHLIGHT_UPLOAD_CHUNK_INVALID`,
   `HIGHLIGHT_UPLOAD_INCOMPLETE`; `HighlightJobSummary.sourceKind?` (an upload says `platform: 'UPLOAD'`,
   `watchUrl: ''`: the frontend never links a watch page for it); `HighlightLimitsView.maxUploadBytes?` and
   `fileSourceEnabled?`. Two optional policy keys, `fileSourceEnabled` (absent = on) and `maxUploadBytes`
   (absent = 4 GiB), kept out of `HighlightPolicyConfig` like the other settings added after version 1, so an older
   image refuses a version that names them and nothing writes them on its own. Migrations
   `20261202100000_highlight_upload_source` (two enums, `highlight_uploads`) and
   `20261202101000_highlight_job_source_kind` (`source_kind` default `LINK`, `source_upload_id` unique). The job's
   `platform` column is not nullable, so an upload job stores the placeholder `DISCORD` (never shown, never denied:
   every reader checks `sourceKind` first); adding a value to `LivePlatform` would have changed Live's own server-pull
   defaults.
9. **Edge.** One nginx location, `~ ^/api/v1/highlights/uploads/[^/]+/chunks/[0-9]+$`, POST only, body cap 5 MiB (4 MiB since ADR-259: exactly one chunk) (the
   service's raw parser allows exactly 4 MiB); every other Highlight route keeps 256 KB. The chunk route is the only
   route with a raw parser, mounted for that path before Nest's JSON parser.

## Not chosen

- **Validating in the worker only.** The user needs the duration, the plan check and a token before the estimate, so
  the API role runs ffprobe on the file. That is a demuxer parse of untrusted bytes in the container that holds
  secrets (Live's server pull already does this for streams). It is bounded (60 s, 256 KB output, whitelists, no
  decode, at most 2 checks at once). Moving it to the worker would need a new gateway route and a wait; **the
  owner/lead should confirm this trade**, see the QA record.
- **One request per file, or base64 JSON chunks like Files.** A multi-GB body in one request fails on a flaky link
  and nginx caps bodies; base64 costs a third more and JSON parsing. Raw 4 MiB chunks, per-chunk retry, resume.
- **A new `LivePlatform` value, or a nullable `platform`.** The first leaks into Live's policy defaults, the second
  touches every reader of the job's platform. A placeholder plus `sourceKind` touches neither.
- **Mounting the work volume in the API.** Gives the API a path the decoders write to.

## Consequences

- A user can start a job when the video site blocks us, on every plan, with the same price, judges and clips.
- A rewind of SCAN to ACQUIRE after the job's work copy was lost cannot fetch the upload again (the sweeper removed
  it once the SOURCE asset existed): the job fails with `HIGHLIGHT_SOURCE_EXPIRED`, the same code a link job gets
  when it cannot re-download. The user starts a new job.
- A job deleted by the worker role before ACQUIRE leaves its upload until the sweeper's 1 hour (the worker has no
  upload port).
- Disk: an upload and its copy exist together until the sweeper's next pass (about a minute); PREFLIGHT reserves
  `max(2 x size, size + scratch)` as for a download.
- Every limit an administrator can change is policy data (`fileSourceEnabled`, `maxUploadBytes`, the plan's length
  and `jobsPerDay`); the chunk size, the 1-hour and 2-minute windows and the 500 bytes a second are code constants.
