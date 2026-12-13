# ADR-272: Highlight uploads above 2 GiB are scanned in windows, the upload size is a setting, more limits are settings, and YouTube downloads have a switch

- Status: Accepted (2026-12-04). Built and tested on fakes (window arithmetic, a fake clamd, a real file range
  stream); a real ClamAV probe was NOT RUN here (see Testing). Not deployed.
- Amends: [ADR-259](adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md) (a file above clamd's
  stream limit is no longer refused: it is scanned in windows) and
  [ADR-254](adr-254-highlight-video-file-source.md) (the upload size is no longer capped at 2 GiB - 3).
- Rules: [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 69](../../rules/69-security-pass-on-every-change.md).

## Context

The owner asked (2026-12-04) for four things in the Highlight settings page:

1. Hard-coded Highlight values that an operator would reasonably tune become admin settings.
2. Uploads above 2 GiB, scanned in pieces, with the largest upload an admin setting.
3. One switch for downloading the video of a YouTube link.
4. The owner also approved keeping the YouTube download feature (see decision 8).

## Decision

### Scanning a file above clamd's limit

1. **Limits.** clamd takes a stream of at most 2,147,483,645 bytes (`HIGHLIGHT_CLAMD_MAX_STREAM_BYTES`, ADR-259). A file
   at or below it keeps the single scan, unchanged.
2. **Windows.** A bigger file is scanned by the isolated worker, through the same clamd INSTREAM client, as overlapping
   byte ranges of the sealed private copy: each window is **1.5 GiB** (below the limit, which leaves room for what
   clamd unpacks inside one window), neighbours **overlap by 256 MiB** (the rule was at least 64 MiB), the first starts
   at byte 0, the last ends at the last byte, and together they cover every byte. A window is a stream of its own:
   its length is declared and checked exactly like a whole file.
3. **Fail closed.** The first window that is found infected refuses the whole file (`HIGHLIGHT_UPLOAD_INFECTED`, the
   scan stops). A window that is refused, errors, times out, has no verdict or is over the limit refuses or retries
   the whole file exactly like a failed single scan (retry then refuse, ADR-259). The file is READY only when **every**
   window said OK; its sha256 is then computed over the whole file.
4. **What this does not do (stated plainly).** A signature that spans a window start or needs the file's start and end
   together can only be seen by whole-file scanning. A window boundary is covered because the overlap is far larger
   than any content ClamAV matches across a boundary, and every window starts a clean parse. The worker also sniffs
   the file and probes it with ffprobe before and after. Windowing is the accepted residual risk for files above
   2 GiB, decided by the owner.
5. **Time.** The check's retry budget, the sweeper's stale-check allowance and the browser's wait all grow by one
   window of time (20 minutes) per extra window, so a big file is never refused only for being big. The copy-stale
   limit for the worker's private copy goes from 3 to 6 hours. (First built with ten minutes per window and a 60 s
   idle timeout over the whole scan; that failed in production, see the amendment of 2026-12-05.)

### The upload size

6. **A setting with a hard ceiling.** `maxUploadBytes` (admin page: whole GiB) is still optional and still not
   seeded. Absent means **4 GiB**, now really in force (before, it was clamped to 2 GiB - 3). The effective size is
   `min(maxUploadBytes ?? 4 GiB, maxSourceBytes, 20 GiB)`. **20 GiB is the hard ceiling in code and in the policy
   schema**, because: it is 16 windows (16 x ten minutes of scan at worst), 5,120 chunks of 4 MiB (the chunk
   protocol allows 6,000 and nginx caps a chunk at 4 MiB with no total body limit), and every size stays an exact
   JavaScript integer (2^53). A bigger file needs a design for the disk, not a setting. `maxSourceBytes` (seed 8 GiB)
   must also be at least the upload size.
7. **Follow-on changes.** The per-user open-upload default becomes `max(4 GiB, largest upload)`; the open-upload
   cross-field rule stays lenient above clamd's limit (a stored policy must stay valid); creating an upload above
   clamd's limit needs `2 x size + minFreeDiskBytes` free (the worker holds a second copy while it scans); the
   admin editor flags an open cap below the largest upload. Link downloads keep their current cap (clamd's limit):
   a link download is not windowed.

### YouTube video downloads

8. **A master switch, on by default.** `youtubeDownloadEnabled` (optional, absent means on, never seeded). Off:
   a YouTube link is refused before anything is charged in a Highlight job (probe, quote, PREFLIGHT, ACQUIRE) with
   `HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED` (403, "upload the file instead"), and chat's link fetch refuses the video
   download with `MediaLinkFailureCode.DOWNLOAD_DISABLED` before the slot and quota (titles and captions still work;
   nothing is charged). It is enforced in live-service on the server, never only in the browser. Uploading TO YouTube
   is not affected. `youtubeDownloadScopeEnabled` is unchanged.
   **Why it exists:** Google's answer to issue 592590047 is "Won't Fix": downloading videos through the API or with
   third-party tools is not approved. The owner decided to keep the feature, default ON, and to carry the Terms of
   Service risk; the switch lets an operator turn it off at once. The Live recorded-video YouTube path is a different
   feature and is not covered by this switch.
9. **Dropped (owner, 2026-12-05), not built:** an admin-configured egress proxy / cookies / PO token fallback for
   YouTube downloads that are blocked from a datacenter address was recorded here as a future item. The owner dropped
   the idea: no proxy, cookie, login or token fallback is planned, and none is in the tree. A blocked link is answered
   as blocked and the user can upload the file.
   **Changed 2026-12-13:** the owner approved a paid fetch service that is asked only after our own attempt is refused,
   never a proxy, cookie, login or PO token of our own: [ADR-302](adr-302-highlight-paid-fetch-for-refused-youtube-links.md).

### Settings that were hard-coded

10. New optional policy keys (absent means today's value, not seeded, validated server-side with a safe minimum and
    maximum, and the current default is shown in the admin form): `freeMaxOpenUploadBytesPerUser`,
    `freeUploadSharePercent`, `failedUploadRetentionHours`, `uploadsPerDayFloor`, `youtubeMaxAccountsPerUser`,
    `youtubeOpenPublicationsPerUser`, `maxSearchesPerJob`. Deliberately NOT settings: ClamAV's limits, the SSRF and
    egress rules, wire and parser caps, ffprobe and output byte caps, the link-download cap, upload idle and abandon
    timings, auto-upload's per-job limit of 5 and the obsolete `clipRetentionDays`.

## Consequences

- A strict schema older than this change refuses a stored policy that carries a new key: write one only by typing it
  (the editor never writes a default) and deploy live-service before an admin sets it.
- **Disk.** For a largest upload `S` and `N` big jobs or uploads at once the volume needs about `N x 2.4 x S` for the
  jobs (each reserves about 2.4 x its source), plus the open uploads on the API volume (counted against
  `diskBudgetBytes`), plus `minFreeDiskBytes` free. Raising the upload size without raising `diskBudgetBytes` makes
  uploads and jobs refuse with `HIGHLIGHT_DISK_UNAVAILABLE`, not fail late.
- Rule 73 is amended: an over-limit file is no longer "refused before it is sent"; it is scanned in windows or refused.

## Testing

Window arithmetic (single window at the limit, limit + 1, 4 GiB, 20 GiB, the exact end and the byte after), a
detection in any window refuses and stops, an error or timeout refuses or retries, the client sends exactly the window
range, the retry budget scales with the size, the switch refuses before any call or charge in every entry point, the
admin view carries every new default and bound. **NOT RUN:** a real ClamAV scan of a window and of a file above 2 GiB
(no scanner is available in this tree and no malware is ever used on production).

## Amendment 2026-12-05: the wait for the verdict is not an idle wait

**Defect shipped in v1.270.0.** clamd says nothing between the last byte of an INSTREAM and its reply. The client kept
its 60 s idle socket timeout armed through that silence, so any stream that took clamd more than 60 s to scan was "no
verdict". Measured on a developer host: 1.5 GiB takes 112 s (13.7 MiB/s). A 3.92 GiB upload was refused
`HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` after four tries; a 2.31 GiB one passed only on the fourth (clamd had cached the
windows it finished after the client left). Single-scan files from about 800 MiB had the same fault since ADR-259. No
file was ever accepted unscanned.

**Decision (fail closed unchanged: no verdict is never a pass).**

11. **Three bounds for one stream.** While bytes are sent: the 60 s idle timeout and a 10 minute send deadline. After
    the last byte the idle timeout is off and the verdict has its own deadline, `2 min + bytes / 2 MiB/s`
    (`highlightClamdVerdictWaitMs`): 14.8 minutes for a window, about 19 minutes for the largest stream. Past it the
    result is TIMEOUT, retried, then refused.
12. **clamd never ends a scan first.** A scan over `MaxScanTime` is answered
    `Heuristics.Limits.Exceeded.MaxScanTime FOUND`, never `OK` (measured on the pinned image with `MaxScanTime 3000` and
    an 800 MiB stream, twice, so it is not cached as clean). The worker reads such a reply as a scan limit: refused once,
    no retry. So `MaxScanTime` goes from 10 to 25 minutes, above the longest verdict wait; a tools test holds it at
    least 5 minutes above. `ReadTimeout` (120) and `CommandReadTimeout` (30) did not cut a scan: they bound waiting for
    the client's bytes (a client that paused mid-stream got `COMMAND READ TIMED OUT`), not the scan.
13. **The outer budgets follow.** Retry window 20 to 40 minutes; window allowance 10 to 20 minutes; sweeper backstop 40
    to 60 minutes; browser wait 25 to 60 minutes, plus 20 per extra window. The sweeper refuses a queued check only when
    **no worker holds any check** (a live lease means the worker is alive; one slow scan must not get the uploads queued
    behind it refused), with a ceiling of 24 hours that no lease lifts. The 90 s lease is renewed every 20 s and does
    not depend on the scan's length.
14. **The same fault in the recorded-video stream scan** (live-service to file-service `scan-stream`, up to 1.6 GB): its
    60 s request idle timeout now applies only while the file is being sent; the 10 minute whole deadline stays.
    file-service's own stream client already did this. Its small-buffer scan (`CLAMAV_SCAN_SOCKET_TIMEOUT_MS`, 30 s
    idle, files up to 50 MB) has the same shape but its size limit does not reach it at the measured rate; not changed.

**Not covered.** A scanner slower than 2 MiB/s still ends as "no verdict" and the upload is refused as unavailable. The
stream-scan route keeps a 10 minute deadline (file-service's and its clamd's too), so 1.6 GB needs about 2.7 MB/s there.
Two client scans that give up leave clamd scanning until `MaxScanTime` (two threads).

**Verified live (2026-12-05, developer host, dev stack).** A 4,200,875,119-byte synthetic H.264 file (3 windows) uploaded
through `https://claw.local` was READY on the first attempt, 451 s after `complete`, with no "no verdict" line; the real
pinned-image spec (`highlight-clamd-real.spec.ts`) passed 5 of 5. Not measured on production hardware.

## Amendment 2026-12-05: a page that embeds YouTube obeys the switch

**Defect.** Decision 8 looked only at the host of the pasted link. yt-dlp follows a page that embeds YouTube (a Steam
workshop item) into its YouTube reader, so with the switch off that page still downloaded YouTube media.

**Decision.**

15. **No YouTube reader at all while the switch is off.** The Highlight probe, the Highlight download and chat's link
    download add `--use-extractors default,-generic,-.*youtube.*` to yt-dlp. This covers every embed, redirect and
    archive copy that would end in a YouTube-named extractor, at the one place they all pass. yt-dlp's refusal is
    answered as `HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED` (chat: `DOWNLOAD_DISABLED`). With the switch on the arguments are
    unchanged.
16. **Fail closed.** A policy that cannot be read blocks the YouTube reader in the Highlight probe and download.
17. **No remembered answer.** While the switch is off the probe route neither reads nor trusts facts cached while it
    was on.

Chat's title and caption reading is unchanged (no media). The Live recorded-video path stays outside the switch
(decision 8).

**Verified live (2026-12-05, dev stack), a Steam workshop page.** Switch on: probe 200, chat fetch stored the file.
Switch off: probe 403 with the code, chat fetch `DOWNLOAD_DISABLED`, a job created from an earlier probe failed at
PREFLIGHT with the code, `chargedMicroUsd` 0 and the wallet unchanged. The Highlight ACQUIRE refusal is covered by
unit tests only (PREFLIGHT stops the job first).
