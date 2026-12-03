# Runbook: prove every upload entry point scans and fails closed

**What it is.** `scripts/qa/upload-scan-proof.mjs` is the dynamic proof behind
[rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) (every byte a user hands us is scanned
before use) and the table in [`context/upload-entry-points.md`](../../context/upload-entry-points.md). The static guard
(`tools/__tests__/upload-entry-points-scanned.test.mjs`) proves the code calls the scanner; this script proves the
running stack really refuses infected bytes and really refuses everything when the scanner is down.

Run it after any change to an upload route, to `FileSecurityManager`, to a scan client (`/internal/files/scan`
callers), or to the ClamAV container.

## Safety

- **Local dev stack only.** It refuses to run unless the base URL is `localhost`, `127.0.0.1`, `[::1]` or `claw.local`
  (also for `--dry-run`, `--file-service-direct` and the ClamAV endpoint). `tools/__tests__/upload-scan-proof.test.mjs`
  proves the refusal. It never touches production, and production is never a valid target even with a tunnel.
- It creates **one throw-away QA user** through the admin API (random password, never printed; the local admin from
  `.env` signs in, as in the other `scripts/qa/live-*` checks), deletes what it stored, and **bans the user** at the end.
- The infected payload is the standard **EICAR** antivirus test string: harmless, the industry test file, not malware.
  The script builds it from two halves at run time, so no file in the repository (and no editor, diff or antivirus on a
  developer machine) holds the contiguous string.
- **Outage phase stops the local ClamAV container** (`docker stop claw-clamav`) and starts it again in a `finally`
  block, on SIGINT/SIGTERM too, then waits (bounded, 300 s) until Docker calls it healthy and a clean upload works again.
  Other people's uploads on the same dev stack fail with 503 while it is down (about 1 to 3 minutes). Do not run it
  while someone else is testing uploads; use `--no-outage` for the quick version.
- Billed routes are never spent: `transcribe-text` only gets payloads that stop before the paid provider.

## How to run

```bash
# the plan, nothing sent, nothing stopped
node scripts/qa/upload-scan-proof.mjs --dry-run

# the full proof (functional + scanner-down), the form to record as evidence
node --env-file=.env scripts/qa/upload-scan-proof.mjs --test-signature --internal

# functional only, scanner untouched
node --env-file=.env scripts/qa/upload-scan-proof.mjs --no-outage

# one group
node --env-file=.env scripts/qa/upload-scan-proof.mjs --no-outage --only=plugin-import,artifacts
```

The dev CA (`certs/rootCA.pem`, or the path in `.env`'s `NODE_EXTRA_CA_CERTS`) is handed to Node automatically.

| Option             | Meaning                                                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dry-run`        | Print the plan and the EICAR self-check (length and public MD5, never the string). Needs no stack and no credentials.                                                        |
| `--no-outage`      | Skip the scanner-down phase (the container is not touched).                                                                                                                  |
| `--test-signature` | Install one harmless marker signature into the LOCAL clamd (and `claw-highlight-clamav` when running); remove it at the end.                                                 |
| `--internal`       | Also test `POST /internal/files/scan` and `upload-internal` on file-service's published port (service token from `.env`, direct).                                            |
| `--only=a,b`       | Groups: `files-upload files-chunked files-extract-text files-transcribe-text artifacts feedback plugin-import workspace-action live-audio highlight-upload internal outage`. |
| `--strict`         | A SKIPPED case also fails the run (use when every entry point must be proved).                                                                                               |
| `--base=URL`       | Default `https://claw.local/api/v1` (through nginx, the real entry point). Direct service ports work too.                                                                    |

Exit code: `0` no FAIL, `1` any FAIL (or SKIPPED with `--strict`), `2` a precondition is not met (stack down, no
credentials, scanner not running, a non-local URL). **SKIPPED is never PASS**: the summary says so, and a run with a
SKIPPED line has NOT proved that entry point.

## Why `--test-signature` exists

ClamAV's EICAR signature is a **whole-file hash**: it matches a file (or an archive member) that is exactly the 68
bytes, and nothing else. EICAR therefore cannot ride inside a WAV, an MP4 or a PNG: the scanner correctly calls those
clean. For those shapes the proof installs one extra signature (`Claw.Test.UploadScanProof`, a 46 byte marker string)
as `/var/lib/clamav/claw-upload-scan-proof.ndb`, reloads clamd, embeds the marker, and removes the file and reloads
again at the end. If a run is killed hard (power loss) the file can stay: it matches only that marker, harmless, but
remove it with `docker exec claw-clamav rm -f /var/lib/clamav/claw-upload-scan-proof.ndb` and
`docker exec claw-clamav clamdscan --reload`. Without the flag, the cases that need it are SKIPPED with that reason.

## What each case asserts

Every infected case is paired with a clean control that must be accepted first: a refusal proves nothing if the clean
control was refused too (that case then FAILs with exactly that reason). A refusal must carry a **security-class code**
(`FILE_SECURITY_CHECK_FAILED`, `PLUGIN_IMPORT_SCAN_REJECTED`, `HIGHLIGHT_UPLOAD_INFECTED`, anything matching
infected/virus/malware/security/antivirus) so an unrelated 422 cannot pass. "Nothing stored" is read back through the
user's own file list (`GET /files`) or artifact list (`GET /artifacts`): the count must not move.

| Group                     | Entry point                                               | Clean control                                                                | Infected                                                                                           | Wrong magic bytes                                     | Scanner down                             |
| ------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| `files-upload`            | `POST /files/upload`                                      | text and zip: 201                                                            | bare EICAR; zip with an EICAR member: 422 security                                                 | `image/png` holding text: 422                         | clean text: 503 `ANTIVIRUS_UNAVAILABLE`  |
| `files-chunked`           | `/files/upload/chunked/init`, `chunks/:n`, `complete`     | 2 chunks: 201                                                                | EICAR split across the chunk boundary: 422 at complete                                             | PNG-claimed text: 422 at complete                     | complete: 503                            |
| `files-extract-text`      | `POST /files/extract-text`                                | RTF read as text                                                             | DOCX with an EICAR member: 422, no text returned                                                   | PDF-named text: 422                                   | clean RTF: 503                           |
| `files-transcribe-text`   | `POST /files/transcribe-text` (billed, nothing paid)      | MP4-shaped file reaches the media probe (`TRANSCRIBE_READ_MEDIA_UNREADABLE`) | marker-carrying MP4-shaped file (EICAR as `.mp3` without the flag): 422 security, before the probe | PNG named `.mp4`: 422                                 | MP4-shaped file: 503                     |
| `artifacts`               | `POST /artifacts`                                         | text: 201                                                                    | EICAR text: 422, list unchanged                                                                    | n/a (text types only)                                 | clean text: 503                          |
| `feedback`                | `POST /feedback` with a `fileId`                          | PNG uploaded then attached: 201                                              | PNG with the marker refused at upload (no `fileId`)                                                | a made-up `fileId`: 400 `FEEDBACK_ATTACHMENT_INVALID` | covered by `files/upload`                |
| `plugin-import`           | `POST /plugins/imports/preview/upload`                    | plugin zip: 200 with a draft                                                 | zip with an EICAR text member: 422, no draft                                                       | PNG named `.zip`: 4xx                                 | plugin zip: 503 `ANTIVIRUS_UNAVAILABLE`  |
| `workspace-action`        | upload actions (OneDrive, SharePoint, Google Drive)       | needs an OAuth connector                                                     | -                                                                                                  | -                                                     | -                                        |
| `live-audio`              | `POST /live/sessions/:id/audio`                           | route unreachable, see below                                                 | -                                                                                                  | -                                                     | -                                        |
| `highlight-upload`        | `POST /highlights/uploads`, `chunks`, `complete`          | MP4-shaped file reaches the probe                                            | marker in an MP4-shaped file: REJECTED `HIGHLIGHT_UPLOAD_INFECTED`                                 | -                                                     | not waited for (20 minute worker window) |
| `internal` (`--internal`) | `/internal/files/scan`, `upload-internal` (service token) | 200 `clean: true`                                                            | 422                                                                                                | 422                                                   | 503                                      |

The outage phase also checks that **nothing was stored while the scanner was down** (file and artifact counts) and that
the scanner is **restored**: container healthy, `PING` answers, a clean upload is accepted again.

### Cases that are SKIPPED today, and why

- **`workspace-action`**: an upload draft needs a connector (OneDrive, SharePoint or Google Drive) with WRITE
  permission, created through an OAuth sign-in. A headless run cannot do that, and the script does not fake a connector.
  The scan of those bytes is proved by the workspace-service tests only.
- **`live-audio`**: since the owner decision of 2026-11-26 no link resolves to `BROWSER_CAPTURE` (`sources.service`
  `capabilityFor` turns the fallback into `LINK_ONLY`), so the route answers `422 LIVE_CAPTURE_NOT_SUPPORTED` for every
  session before it reads the body. A session made from a YouTube link is `RECORDED` and would start a video download.
  The route cannot be exercised from outside; revisit when a source can be captured again.
- **`highlight-upload`**: needs the optional `highlight-scan` compose profile (`claw-highlight-clamav`). Start it with
  `COMPOSE_PROFILES=highlight-scan ./scripts/claw.sh up`, then run with `--test-signature`. The Highlight worker's own
  scan is also covered by `scripts/qa/highlight-worker-network-proof.mjs`.

## Reading a FAIL

| Line says                                  | Meaning                                                                                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `got 200/201 ...` for an infected payload  | **Fail open**: the route accepted infected bytes. A security bug; fix before anything else.                                                           |
| `got 422 ...` without a security code      | The route refused for another reason (parser, shape) before or instead of the scan: the scan is not the gate.                                         |
| `refused ... but the stored count changed` | The refusal came after the bytes were stored.                                                                                                         |
| `the clean control was not accepted`       | The proof is not valid for that route (down, restarting, plan gate). Fix the stack first, rerun.                                                      |
| `outage ... got 200/422/502/504` (not 503) | The route does not fail closed with a retryable 503 (or the gateway times out first: nginx read timeout is below the scanner client's 90 s deadline). |
| `scanner restored and healthy` FAIL        | Run `docker start claw-clamav` by hand and read [runbook-clamav-unreachable](runbook-clamav-unreachable.md).                                          |

The dev stack reloads a service on every source edit, and nginx answers 502 while it restarts: the script retries a 502
up to six times (5 s apart) and waits up to 90 s for a clean upload to work before it starts. A result taken while
another agent is editing the same service is not evidence: rerun in a quiet window.

## Evidence

Record the full run (`--test-signature --internal`, outage included) in the QA record's security lane (L12) with the exact
command, the PASS/FAIL/SKIPPED counts and every SKIPPED reason
([rules/60](../../rules/60-qa-evidence-is-mandatory-and-machine-checked.md), [rules/69](../../rules/69-security-pass-on-every-change.md)).
