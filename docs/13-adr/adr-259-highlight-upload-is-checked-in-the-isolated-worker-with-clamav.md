# ADR-259: An uploaded video is checked in the isolated worker, and scanned by ClamAV first

- Status: Accepted (2026-12-03, owner decision). Built and tested; deploy state is in the QA record.
- Amends: [ADR-254](adr-254-highlight-video-file-source.md) (the check of an uploaded file ran in the API container; its
  "Not chosen: validating in the worker only" is now the decision) and [ADR-237](adr-237-highlight-studio.md) (a new
  network member of the worker's boundary).
- QA: [highlight-upload-clamav-worker-check](../qa-evidence/2026-12-03-highlight-upload-clamav-worker-check.md).
- Code: `apps/claw-live-service/src/modules/highlights/upload-check/` (the worker's check), `.../upload/` (the API side,
  now only queues), `infra/clamav/`, the `highlight-clamav` service in `docker/docker-compose.{prod,dev}.services.yml`.

## Context

An uploaded video is hostile bytes. ADR-254 ran `ffprobe` on them inside the API container, the one that holds the
platform's secrets, and scanned them with nothing. The owner decided (2026-12-03): the uploaded video is scanned by
ClamAV, nothing on that path ever runs a shell, the upload is secure, and the check moves to the isolated worker, which
holds no secret and has no route out.

## Decision

1. **The API only queues.** After the last chunk, `complete` flushes the file, renames it `upload.part` to `source.bin`
   (a file whose size is not the recorded one, or is above the cap, is refused here) and moves the row to `VALIDATING`
   (the "checking" status the client already polls; no new enum value) with the caller's limits stored on it
   (`check_max_seconds`, `check_max_height`, `check_max_bytes`, `check_queued_at`). The API never opens the bytes with a
   parser and never runs a process on them: `HighlightUploadValidatorService` is gone, and the upload module no longer
   injects the media tool. The 202 + polling contract is unchanged; the client waits up to 25 minutes (it was 10).
2. **The worker claims and checks.** `upload-check/` runs in `highlight-worker` and `all` (never starts in `api`). Every
   3 s the loop claims at most **one** queued row per replica with a lease (90 s, renewed every 20 s) and a generation
   fence (`check_generation`, like a job), reads the file from the upload volume **read-only**, and writes only the
   verdict through the worker's restricted database role. Order: size and cap, **magic bytes** (MP4/MOV `ftyp` at byte 4,
   Matroska/WebM EBML; the extension, content type and name are never looked at), then **ClamAV**, and only a clean file
   reaches `ffprobe` (bounded media tool: `-protocol_whitelist file`, the format whitelist, 60 s, 256 KB of output, no
   decode), then the same container, length, height and decoder-bomb rules as before. The sha256 comes from the same pass
   that streams the file to the scanner. READY carries `scanned_at`; the API hands out a token only for a READY row with
   `scanned_at`, and `isUsable` says the same, so a row no scan cleared is never usable.
3. **The worker's grants.** `highlight_uploads` is SELECT plus UPDATE of 13 columns only (the verdict, the measured
   facts, `scanned_at`, and its own lease, fence, attempt and retry columns; never the owner, size, extension, chunk
   bitmap or the queued limits), and a trigger (`highlight_worker_upload_guard`) lets it move a row only from
   `VALIDATING` to `READY` (with scan time, hash and length) or `REJECTED` (with a code), never rewind a generation, never
   insert or delete. `gateway/constants/highlight-worker-grants.constants.ts`; proved on real Postgres.
4. **ClamAV, dedicated.** A new service `highlight-clamav`: the official `clamav/clamav-debian` image pinned by version and
   digest (`1.5.5@sha256:5d5e5c41...`, the same image as file-service's `clamav`, ADR-262), run as uid 1000 with a read-only root, every capability dropped,
   `no-new-privileges`, 2 CPUs, 3 GiB with no swap, 128 processes, no published port, no `.env`, a `clamdcheck.sh`
   health check, and the configuration of `infra/clamav` (a directory mount). It is **not** the existing `clamav` service
   of file-service: that one is on the shared network every service reaches; this one is reachable only from the worker.
   Signatures: its own `freshclam` daemon (12 checks a day) on a named volume that survives a recreate.
5. **Networks.** A new internal network `claw-highlight-scan` (same two no-host-address options as the other internal
   networks) holds exactly `highlight-worker` and `highlight-clamav`. The scanner also joins `claw-highlight-scan-uplink`,
   an ordinary bridge that holds only the scanner, for its own signature updates. The worker is **not** on the uplink, so
   the worker still has no route out: it speaks to clamd on the internal network only. `tools/__tests__/highlight-worker-
network.test.mjs` pins every member, the scanner's hardening and the image pin; `scripts/qa/highlight-worker-network-
proof.mjs` proves it with real containers.
6. **The wire.** `HighlightClamdClient` is a plain TCP client of clamd's INSTREAM protocol: one socket, `zINSTREAM`,
   length-prefixed frames (256 KiB), a zero frame, one reply line. No `clamscan`, no shell, no child process. A size cap
   equals the upload cap (refused before a byte is sent), a connect timeout (5 s), an idle timeout (60 s) and a whole-scan
   deadline (10 min). Only the lines `stream: OK` and `stream: <name> FOUND` are verdicts; the name is thrown away.
7. **Fail closed.** Infected: the row is refused with `HIGHLIGHT_UPLOAD_INFECTED` and the file is deleted (the worker's
   volume is read-only, so the API deletes it: at the first status poll and in the sweeper's next pass); the user is never
   told the signature and only `infected=true` is logged. A scanner that is down, still loading, silent, answering
   garbage or with a smaller limit gives **no verdict**: the row stays `VALIDATING` and is retried with a wait before each
   try (15 s, 45 s, 120 s), at most 4 tries and 20 minutes from the queue, then refused with
   `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`. A claim taken again and again with no ending (a worker that keeps dying) is
   refused after the fourth. The API's sweeper refuses a check still queued after 40 minutes (no worker alive). Nothing
   accepts an unscanned file.
8. **Two limits found by measuring the real image** (not by reading documentation):
   - ClamAV answers `stream: OK` for bytes it **did not scan**, in two ways (measured again on 1.5.2 and 1.5.5, the
     same on both). A top-level file above `MaxFileSize` is `OK` unless **`AlertExceedsMax yes`** is set (a 3 MB stream with a
     1 MB limit: `OK` without it, `Heuristics.Limits.Exceeded.MaxFileSize FOUND` with it). A **member of an archive** above
     `MaxFileSize` is skipped and the reply is `OK` **even with `AlertExceedsMax yes`** (a zip of 153 KB holding a 150 MiB
     member that a test signature matches); only a member that takes the whole scan over `MaxScanSize` is reported. A stream
     above `StreamMaxLength` is not an `OK`: clamd answers `INSTREAM size limit exceeded. ERROR` and the client refuses it.
     So the configuration needs all three things: the limits raised, **`MaxFileSize` never below `MaxScanSize`**, and
     `AlertExceedsMax yes`. `infra/clamav/clamd.conf` sets `StreamMaxLength`, `MaxFileSize` and `MaxScanSize` to the largest
     accepted value (all three equal) and `AlertExceedsMax yes`, so a file over any limit is `Heuristics.Limits.Exceeded...
FOUND` (refused) and a large archive member is scanned (the zip above: FOUND by the test signature). The same proof for
     the file-service scanner is in [ADR-262](adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md).
   - libclamav scans at most **2,147,483,645 bytes** (2 GiB minus 3; a stream of exactly that size was scanned, one byte
     more was refused). `highlightUploadMaxBytes` therefore never exceeds `HIGHLIGHT_CLAMD_MAX_STREAM_BYTES` =
     2,147,483,645: the default upload cap was 4 GiB, so **the effective maximum upload is now 2 GiB minus 3**. A longer
     video uses the link path. The admin's `maxUploadBytes` may be set higher; the effective cap is the smaller.
9. **Development.** The dev compose declares `highlight-clamav` as the optional profile `highlight-scan`
   (`COMPOSE_PROFILES=highlight-scan`), on the shared network, same image and configuration. Without it a dev upload
   cannot be checked and is refused as "scan unavailable", unless `.env` sets `HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP=true`: the
   one explicit development switch. It works only with all three of the flag, a `NODE_ENV` that is not `production` and
   `LIVE_ROLE=all`; a production configuration refuses to boot with it; the worker's configuration does not read it;
   production compose never carries it (a test fails on the word). It logs a warning once and still hashes the file.
10. **Contracts, additive.** Error codes `HIGHLIGHT_UPLOAD_INFECTED` and `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` (503 where an
    HTTP status is needed; they travel as the upload's `errorCode`). Messages in 13 locales: the progress text of the
    check ("Checking the file for safety"), the refusal ("This file was blocked because it did not pass the safety scan")
    and the scanner outage ("We could not scan the file right now. Please try again in a few minutes"). Migration
    `20261203100000_highlight_upload_check`: ten nullable or defaulted columns; and one statement that refuses an upload
    an older image left `VALIDATING` or `READY` with no job (it was never scanned; its owner starts again, the sweeper
    removes the file). A job that already took such a file keeps working.

## Amendment 2026-12-03 (Track L): every byte path is scanned, not only the upload

The owner ordered "every byte anyone can hand us is scanned by ClamAV plus the multi-check pipeline, 100%". An audit of
live-service found three more paths where outside bytes reached ffprobe, ffmpeg or a disk with a sniff only or nothing.
All three are closed in the same shape as the upload check: sniff first, scan second, **a scanner with no verdict is a
refusal that is retried later, never a pass**. No second scanner, no shell.

11. **G3, a Highlight link source (the worker).** After yt-dlp finishes and before the first ffprobe, ACQUIRE calls the
    new `HighlightSourceScanPort` (`HighlightSourceScanService`, provided and exported by the upload-check module): size
    and cap, a magic-byte sniff that knows MP4/MOV, Matroska/WebM, MPEG-TS and FLV (the containers a download can be; an
    upload still accepts only the first two), then the upload check's own scan over `HighlightClamdClient` (it is the
    same method: the same fail-closed outcomes and the same development switch). Infected, not a video, too large or empty
    deletes the file and fails the unit with `HIGHLIGHT_UPLOAD_INFECTED`, `HIGHLIGHT_SOURCE_UNSUPPORTED`,
    `HIGHLIGHT_SOURCE_TOO_LARGE` or `HIGHLIGHT_SOURCE_FAILED` (the job page already translates all of them in 13 locales).
    No verdict is `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`, a transient media error in the outage class: the unit is retried 8
    times (waits of 10, 60, then 300 s: about 26 minutes, the engine's rule for a dependency that does not answer; the upload
    check's own rule is 4 tries in 20 minutes) and then the job fails. The downloaded file is kept between tries, so a retry
    scans it again and does not download it again. Billing, retention and quota are unchanged: these codes are not in the
    user-caused list, so a scanner outage never counts against the month. An upload job is not scanned a second time (its
    check did, and the copy must match the signed sha256); a source an earlier run recorded is not scanned again.
    The download is capped at the smaller of the policy's `maxSourceBytes` and 2,147,483,645 bytes, so a file ClamAV cannot
    take is refused while it downloads, not after: **a long 1080p video can no longer be downloaded above 2 GiB - 3**; the
    admin lowers `maxSourceHeight` to shrink downloads. (This is the same decision as the upload cap; "Letting an
    over-limit file through with a warning" stays not chosen.)
12. **G6, browser tab audio (the API role).** `POST /live/sessions/:id/audio` scans each chunk (RIFF/WAVE, at most 400 KB)
    through file-service `POST /api/v1/internal/files/scan` after every cheap check and before the chunk is queued. 422
    `LIVE_CAPTURE_AUDIO_INVALID` for a refusal, 503 `LIVE_CAPTURE_SCAN_UNAVAILABLE` for no verdict, nothing queued. The API
    role cannot reach `highlight-clamav` (that network is the worker's and the scanner's alone), so it uses file-service's
    endpoint, which runs the whole `FileSecurityManager` pipeline over the bytes and stores nothing.
13. **G4, Live Intelligence segments and recordings (the API role).** Every HLS segment (init segment included) is sniffed
    (the families ffmpeg is allowed to open there) and scanned BEFORE it is written to the disk; a recorded video is
    scanned BEFORE ffprobe. The default of the order was "scan everything"; it holds for segments, which are a few MB and one
    call each. **Recordings (decision 13, amended the same day): the 15 MiB limit is gone.** Up to 15,000,000 bytes a recording
    takes the base64 route like a segment; above that, up to 1,600,000,000 bytes, it is STREAMED to file-service
    `POST /api/v1/internal/files/scan-stream` ([ADR-262](adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md)
    addendum): the file is read from the disk and piped with its `Content-Length` and the same `x-scan-size` (never chunked,
    no name), `x-scan-media-class` `video` or `audio`; file-service checks the first 8 KiB is a container of that class and not
    an archive, then ClamAV over INSTREAM in constant memory. Live never holds the file whole (proven with a 400 MB stream:
    memory grows by far less than the file). Only `200 { clean: true }` is a pass; 422, 413 and 400 are refusals (a 400 is a
    bug of ours); 503 `SCAN_BUSY` or `ANTIVIRUS_UNAVAILABLE`, any other answer, and a socket that breaks while the file is being
    sent are no verdict (a stream cannot be replayed: the file is sent again on a later poll, after a 15 s wait, and every
    no verdict counts toward the 10-minute scan-unavailable ceiling, never toward the poll failures). At most ONE stream scan is
    in flight per live-service process (file-service takes two in all), and the whole exchange has a 10-minute deadline and a
    60 s idle limit. Above 1,600,000,000 bytes a recording is refused (`TOO_LARGE`), never skipped. **A limit of this route:**
    file-service's class check knows MP4, WebM, Matroska, AVI, MPEG-PS and HEVC for video and WAV, Ogg, FLAC, M4A, WebM, MP3
    and ADTS for audio, and (since the same-day fix, ADR-262 addendum) the other containers live-service's own sniff takes
    (MPEG-TS, FLV, AC-3, files without `ftyp`, and more); the base64 route has no class check. A
    refusal that arrives early while the file is still being sent can reach Live as a reset (no verdict): it is asked again
    and the ceiling ends it. The local fixture broadcaster is platform content, not scanned.
14. **The contract with file-service** ([ADR-262](adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md),
    `POST /internal/files/scan`; rule 73), coded against and faked in tests: `{ filename, mimeType, contentBase64 }`, `200 { clean:
true }` the only pass, 422 a refusal, **503 and every other answer (an older file-service's 404, 401, a malformed 200, a
    timeout of 15 s) no verdict**. The name is a fixed generic one; the type is `audio/wav` for a chunk and
    `application/octet-stream` for media (file-service's content check knows audio and video types by their own signatures,
    and Live has already decided the family). **Deploy file-service first**, or every chunk, segment and recording is refused.
15. **Audited and left as it was.** The Highlight worker gateway's `speech` route (a WAV sniff only) handles audio the worker
    cut with ffmpeg from the SOURCE asset, which is either a scanned upload or a scanned link download: no outside byte
    enters there. Text and metadata (the yt-dlp probe JSON, HLS playlists capped at 4 MB, a share link's redirect headers,
    Google and model JSON) reach no media parser and no disk. The HLS proxy passes a third party's bytes on to the viewer's
    own browser and parses only playlist text. The chunks of an uploaded file are written to the API's volume before the
    check (never parsed there, never run, swept after an hour if abandoned): that is the one place unscanned outside bytes
    sit on a disk, by design of this ADR's decision 1.

16. **Independent attack review of the upload check (2026-12-03), what changed.** Built and tested; the migration
    `20261203100000` is unchanged (the guard trigger is written by the worker-role provisioning at boot, not by a migration).
    - **Scan and read were two opens of the same path (item 1).** The API container writes the uploads volume, so a new
      file of the same size could replace the scanned one before ffprobe opened the path (proven: ffprobe parsed the swapped
      bytes while the recorded sha256 was the scanned one's). The check now reads the upload ONCE into a worker-private copy
      (`work/upload-check/<id>-g<generation>.bin`, created exclusively, mode 0400, in the worker's own volume, never the
      uploads volume); the size, the signature, the scan and ffprobe all read that copy. It is removed when the check ends
      (a copy a crashed worker left is removed after 3 hours at start). Cost: up to 2 GiB of worker disk for the length of
      one check, one check at a time per replica, not counted in the job disk budget; a disk that cannot hold it is "no
      verdict" (retried, then `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`), never a pass. The same rule in ACQUIRE: an uploaded file
      is copied into the job and hash-checked against the signed identity FIRST, and only the verified copy is probed (it was
      probed on the upload volume before). For a link download, which only the worker's own processes write, the scan
      returns the sha256 of what it read and ACQUIRE compares it with the digest of the file it records (no extra I/O): a
      file swapped after the scan is deleted and never recorded. A swap could still be parsed by ffprobe in that window; only a
      copy would close it, at 2 GiB of extra disk per job, which was not judged worth it for a volume no outside party writes.
    - **The guard trigger let the worker approve any queued upload (item 2).** `highlight_worker_upload_guard` now lets the
      worker role finish (READY or REJECTED) only a row whose own lease has not expired, and READY only with a lowercase
      64-hex sha256, a length from 1 ms to the plan limit queued with the row (+1% and 5 s, the check's own tolerance), a
      picture of 1 to 32768 in each side whose smaller side is within the queued height limit, and a scan time within 60 s of
      now. **Second review (RV-L): that lease clause alone was bypassable** (the worker role may write the lease columns
      itself, so it could extend an expired lease and then approve the row, and one UPDATE could approve every queued row).
      The guard now also classifies every lease write: a CLAIM moves the generation up by one on a row nobody holds whose
      retry is due and takes a lease of at most 10 minutes; a RENEWAL keeps the generation and owner of a lease still held
      and moves it at most 10 minutes; a RELEASE clears both columns of a lease still held; any other write of the lease is
      refused. A verdict is a release (the same statement may not write a lease), and a second statement-level trigger
      (`highlight_worker_upload_statement_guard`, a transition table) refuses any worker UPDATE that touches more than one
      row. **This narrows the gap, it does not close it:** the worker role is shared and is the checker, so a compromised
      worker can still claim an unleased queued row and finish it with a made-up hash inside the bounds (and cannot tell
      worker A from worker B). The real controls are the hash handshake (ACQUIRE compares the copy's sha256 with the signed
      identity, so a made-up hash gives a job that fails) and the worker's isolation. Proved as the real role on Postgres
      (`highlight-worker-db-role.pg.spec.ts`, the reviewer's repro included).
    - **A scanner limit was shown as an infection (item 3).** clamd reports `Heuristics.Limits.Exceeded.*` as FOUND. It is now
      a separate reply (`LIMIT_EXCEEDED`, matched before the name is dropped) and ends as `HIGHLIGHT_SOURCE_SCAN_LIMIT`:
      refused once, no retry, no signature in the answer or the log. Other "Heuristics.*" detections stay infections.
    - **A limit we introduced never costs the user a job (owner decision 2026-12-03, review RV-L item 6).** A new code,
      `HIGHLIGHT_SOURCE_SCAN_LIMIT` (translated in 13 locales, mapped in the frontend), is used when the file is above what
      the scanner can take (2 GiB minus 3), when clamd reports a limit, and when a link download overflows the scannable cap
      while the policy would have allowed more. It is not in `HIGHLIGHT_USER_CAUSED_FAILURE_CODES` (nor are
      `HIGHLIGHT_UPLOAD_INFECTED` and `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`), so none of them burns a monthly job.
      `HIGHLIGHT_SOURCE_TOO_LARGE` stays for the user's own too-large video and for a file above the policy's own cap.
    - **First atoms (review RV-L item 9).** A real MP4 or QuickTime file need not open with `ftyp`: the upload and link
      sniffs also take `moov`, `mdat`, `free`, `skip`, `wide`, `pnot` and `junk` at byte 4 (what ffmpeg's own MOV probe
      takes), and Live's sniff the same; the scan and ffprobe's `mov,matroska,webm` whitelist still decide after it.
    - **Private copies do not pile up (review RV-L item 5).** A crashed claim leaked up to 2 GiB under `<id>-g<n>.bin`.
      A new claim now removes the lower-generation copies of the same upload before it writes its own, and the loop looks for
      copies older than 3 hours on its tick (at most every 10 minutes), not only at boot.
    - **The upload probe loaded parsers an upload never needs (item 5).** `MediaToolPort.probeFile` takes a
      `HighlightProbeScope`; UPLOAD passes `-format_whitelist mov,matroska,webm` (no mpegts, flv or wav), in the check and in the
      ACQUIRE copy. Downloads keep the full list.
    - **The fake scanner overstated real detection (item 6).** Real ClamAV answers "OK" for EICAR inside an MP4 (measured);
      the fake flagged any stream that contained it. The fake now flags the EICAR file only when it is the whole stream,
      and has its own virus marker for "a file with a virus in it" (`fakeVirusMarker`). No spec claims real EICAR detection
      except `highlight-clamd-real.spec.ts`, which runs against the real pinned image.
    - **Live's own yt-dlp no longer merges before the scan (review RV-L items 2 to 4).** The recorded-video download used
      `--merge-output-format mkv` with `bv*+ba` selectors, so yt-dlp's ffmpeg joined two streams in the container that holds
      the platform's secrets BEFORE the scan. Its selectors now have no `+` and the merge flag is gone (a site that offers only
      separate streams gives audio only). `--max-filesize` is 1500M (1,572,864,000 bytes, under the 1,600,000,000 the stream scan takes; it was 14M while only
      the base64 route existed, and `tools/__tests__/upload-scan-cap-agree.test.mjs` keeps it at or below the stream cap),
      so a recording over the limit is not downloaded to be refused; yt-dlp's
      "larger than max-filesize" skip becomes `RecordedVideoTooLargeError`, and the run ends AT ONCE as FAILED
      (`LiveRunFatalError`: also an infected or unusable recording), not after 30 polls. A run's end reason is only
      `FAILED` (the page has no per-reason text for a run), so this is not a separate translated message; a resolve-time
      refusal would need the probe to know the size, and giving the probe a format selector could make probes fail for sites
      the selector does not match: not done. A scan with no verdict (a file-service restart) no longer counts as a failed poll:
      the run waits, with its own ceiling of 10 minutes in a row (`WORKER_SCAN_UNAVAILABLE_CEILING_MS`), then ends; an infected
      input ends the run at once; a segment that is only unsupported or too large is an ordinary failed poll. **Residual risk:**
      the Highlight link download still merges video and audio with yt-dlp's own ffmpeg before the scan (the 1080p path needs
      two streams); it runs in the isolated worker, which holds no secret and has no route out, with the `-format_whitelist`
      and `-protocol_whitelist file` flags on every merge step.
    - **Known availability risk, not fixed (item 4).** One open upload per user and a daily create cap bound one account.
      Many accounts are bounded only by the open-upload budget: the `diskBudgetBytes` default is 100 GiB (and 20 GiB must stay
      free) against up to 2 GiB per upload, so about 50 accounts that each start a sparse upload can reserve the budget until
      the sweeper removes them (abandoned after 1 hour). A global cap on queued scan bytes was not added: it would change the
      reservation rule that the API's create route and the sweeper share, and sign-up abuse is the control that bounds it
      (rule 69). Watch: `highlight_uploads` rows in `UPLOADING`/`VALIDATING` by user, and the volume's free space.

## Amendment 2026-12-03 (queue fairness): one user's open bytes are capped

17. **A per-user byte cap.** The uploads of one user that are open or waiting (`UPLOADING`, `VALIDATING`, `READY`) may
    reserve at most `maxOpenUploadBytesPerUser` together: an optional, admin-editable policy number (absent = 4 GiB,
    range 1 byte to the disk ceiling), written by no seeder and no migration, so an administrator's value is never
    changed. A create that would pass it is refused with 429 `HIGHLIGHT_UPLOAD_SPACE_LIMIT` (13 locales). The sum and the
    insert run in one transaction under a per-user advisory lock, so parallel creates on any replica cannot pass it
    together (`highlight-upload-reservation.pg.spec.ts`). Like the other added keys, an older live-service refuses a
    version that names it. A version whose cap is below the largest file it lets a user upload (`maxUploadBytes`
    after the source and scanner limits) is refused, by the server and by the admin editor.
    A create replaces the caller's idle upload only after the new one exists: a refusal (cap, disk, file system)
    leaves the old one, and its bytes are not counted against the create that replaces it.
18. **An upload with no chunk is dropped after 10 minutes**, not 60. The expiry is conditional on the bitmap still being
    empty and the row still being idle, so a chunk that lands at that moment, or a repeated create that hands the same
    upload out again (which restarts its idle clock), wins.
19. **What this does not close.** The cap and the shorter time bound one account and cheap empty reservations. Many
    accounts that each send one chunk can still reserve the `diskBudgetBytes` budget for an hour (item 16, risk 4).
    The sum over all users is still read without a lock. (Narrowed on the same day by decisions 20 to 22.)
20. **A Free account holds about one largest file.** Its open-upload cap is
    `min(freeMaxOpenUploadBytesPerUser ?? the largest upload, the cap of item 17)`: with the defaults about 2 GiB
    instead of 4 GiB. Priced plans and administrators keep item 17.
21. **Part of the shared space is kept for priced plans.** A Free create is refused (503
    `HIGHLIGHT_DISK_UNAVAILABLE`) once all open uploads would pass
    `max(diskBudgetBytes x (freeUploadSharePercent ?? 50) / 100, the largest upload)`: 50 GiB of the 100 GiB default.
    The floor means an empty volume takes any single upload a plan allows. This sum is taken under one advisory lock
    (`highlight:upload-pool`, after the per-user lock), so many accounts at once cannot pass it. Both numbers are
    optional policy keys written by no seeder; the admin editor has no field for them yet.
22. **An upload still receiving 24 hours after it began is dropped.** One chunk an hour no longer holds space for
    weeks. A code constant like the other expiry times; a day takes the largest file at 25 KB a second.
23. **Still open.** About 25 Free accounts that keep uploading can fill the Free half, which blocks other Free users
    (priced plans keep the other half) until the uploads expire. The check of item 16 (`diskBudgetBytes` for priced
    creates) is still read without a lock.

## Amendment 2026-12-24: the scanner digest moved

Upstream rebuilt the `1.5.5` tag. Both scanners are now pinned to `1.5.5@sha256:cae7b04f62d6...`; the digest in the
decision above is the one of 2026-12-03. Version, configuration and behaviour are unchanged.

## Amendment 2026-12-05: timeouts

The 60 s idle timeout and 10 minute whole-scan deadline of decision 6, and the times of decision 7, are replaced: see
[ADR-272](adr-272-highlight-big-uploads-are-scanned-in-windows-and-more-limits-are-settings.md), amendment 2026-12-05. The idle timeout now applies only while bytes are sent.

## Secure upload review (what was a gap, what was already right)

Already right and now tested: random on-disk names (the folder is the row's id, the file is `upload.part` then
`source.bin`; no user text reaches a path), folder 0750 and file 0640 (checked on Linux in
`highlight-upload-files-mode.spec.ts`), no link followed (`O_NOFOLLOW`, `lstat`), the size cap before (create) and after
(seal, check), the duration cap (plan length at check), one active upload and a daily cap per user, a replayed chunk
changes nothing, abandoned `UPLOADING` and `VALIDATING` rows and their folders are swept, a foreign id is a 404, the chunk
route is the only raw parser. Gaps fixed here: no magic-byte check (added, first); a refused or infected file stayed until
the sweeper (now deleted at the first poll); the cap could exceed what can be scanned (clamped); a check stuck with no
worker was refused as "expired" with no code (now `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE`). nginx's chunk location cap was
5 MiB for a 4 MiB chunk and is now **4 MiB**, exactly the chunk size and the raw parser's limit (a raw body has no framing,
so a full chunk is exactly 4 MiB); `tools/__tests__/live-nginx-routing.test.mjs` keeps the three equal. This is the one
nginx change of this ADR (locations.conf and the distributed template): reload nginx.

## Never a shell

`upload-check/__tests__/highlight-upload-no-shell.spec.ts` reads the source of the upload module, the check module and the
clamd client and fails on any `child_process`, `spawn`, `exec`, `execSync`, shell option, `sh -c`, scanner binary or
runner started there; the API upload module cannot reference the media tool at all. The one tool that reads the bytes,
ffprobe, goes through `HighlightFfmpegRunnerService` and `runBoundedProcess` (`shell: false`, an argument array, both
asserted in the same spec).

## Not chosen

- **Reusing the existing `clamav` container.** It is on the shared network, so everything on it (and the worker, if it
  joined) could reach it, and a hostile file would be parsed in the scanner file-service also depends on.
- **Giving the worker a route to the internet for freshclam.** The scanner has its own route for that; the worker has none.
- **A separate updater container so the scanner needs no route out.** Stronger (the process that parses hostile bytes
  would have no route), but the owner asked for freshclam inside the scanner container. Recorded as the next hardening step.
- **`clamscan` on a file the worker holds, or a shared volume with the scanner.** A binary and a path instead of a socket and
  bytes; the scanner would need the upload volume.
- **A new `CHECKING` enum value.** `VALIDATING` already means that to the client and the database; a new value changes the
  shared enum, the database type and every reader for no gain.
- **Letting an over-limit file through with a warning.** A file the scanner could not fully scan is refused.

## Consequences

- A user waits for the check on the worker (seconds for a normal file, longer for a big one; minutes if the scanner is
  restarting). The check of a 2 GiB file took 150 s end to end on a Windows Docker Desktop test host.
- The scanner holds about 1 GiB resident (measured 962 MiB right after start) and is limited to 3 GiB; a signature
  reload keeps the old engine until the new one loads. The host needs that memory in addition to the worker's 3 GiB.
- A broad deploy force-recreates the scanner (it is an image-only service whose configuration is a directory mount): for
  a minute or two its signatures load and uploads retry; a deploy never drops signatures (named volume).
- A taken-over worker could write `READY` with a made-up `scanned_at` for any `VALIDATING` row (it is the checker). That is
  within what a taken-over worker can already do (see the runbook), and it cannot make a file readable by anyone: the
  token still needs the file's hash to match when the job's copy is made (ADR-254).
- Deploy: see the runbook "Upload scanner" (migration first, the scanner healthy before live-service and the worker are
  recreated, then nginx reloads for the chunk cap).

## Amendment 2026-12-03: the scanner's own health (built and tested, not deployed)

The scanner had no status-page row, no `claw_service_up` and no alert, because nothing but the worker can reach it. That
stays true. The worker (the engine roles; not a development stack with the skip switch) asks clamd `zVERSION` once a
minute over the INSTREAM path it already has and upserts one row, `highlight_scanner_health` (reachable, daily database
version, its build time, checked at). `live-service`'s `/health` reads the row and answers `up`/`down`/`disabled` for the
scanner and for "signatures at most 2 days old"; health-service lifts both into the status component
`highlight-antivirus`, the same way file-service's ClamAV appears. Old signatures read Degraded, an unreachable scanner or
a row older than 5 minutes reads Down (production only; development without the profile reads Disabled). Review RV2:
"unreachable" is written only after two probes in a row got no answer; a `checked_at` more than 1 minute in the future
counts as stale (the worker writes it); `/health` does not read the row when its database check failed.

- The worker role gains `SELECT, INSERT, UPDATE` on that one table; a CHECK constraint allows one row only. A taken-over
  worker can lie about the scanner's health; it already decides every upload's verdict.
- Not chosen: letting health-service or live-service reach clamd (opens the isolated network); a worker gateway route (a
  new write route on the API for a value one row carries); a `claw_highlight_signature_age` gauge (the two up/down rows
  need no new exporter code; the age is in live-service's `/health` and the worker's log).
- No alert rule: the stack has no alert mechanism. Runbook: highlight worker, "Scanner health on the status page".
