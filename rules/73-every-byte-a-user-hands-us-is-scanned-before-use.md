# Rule 73 — Every byte a user hands us is scanned before it is used

**Status:** NON-NEGOTIABLE. Urgent security incident, owner order 2026-12-03: "every byte anyone can hand us is scanned by
ClamAV plus the multi-check pipeline, 100 percent." An audit that day found the file-service upload route was the only
user-byte entry point that scanned. Text extraction, transcription, artifacts, plugin imports, Live audio, drive uploads
and the Highlight link source all took, parsed, forwarded or stored bytes with no verdict. Extends
[rules/08](08-security-rules.md) and [rules/21](21-security-and-secrets.md), which name the pipeline;
this rule says where it must run and how a missed path fails the build.

**Decision:** [ADR-262](../docs/13-adr/adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md) ·
**Runbook:** [skills/add-an-upload-path.md](../skills/add-an-upload-path.md) · **Table of every entry point:**
[context/upload-entry-points.md](../context/upload-entry-points.md) · **Reference pipeline:** `FileSecurityManager.runAllChecks`
in claw-file-service · **Isolated zone:** [ADR-259](../docs/13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md)

## What a user byte is

A byte the platform did not make and a user, a stranger or a third party can influence. Every one of these counts:

- a multipart file, a raw `application/octet-stream` chunk, a base64 or data-URL string in a JSON body, an NDJSON import;
- a dragged, pasted, recorded or screen-captured file (the browser calls them all uploads);
- an entry inside an archive, expanded one by one;
- a byte fetched from a URL the user supplied (a Highlight link, an HLS segment, an imported repository archive);
- a byte the platform relays OUT to a third party on the user's behalf (Drive, OneDrive, SharePoint, a speech or vision provider).

A signed webhook body and an agent-service JSON message are not user files: they are text, capped, and checked by
signature. They are still listed in the guard, as text-only entries with their cap.

## Mandatory rules

1. **Used only after a verdict.** A user byte is stored, parsed, transcribed, transcoded, decoded, forwarded, queued or
   attached to a model only after the filename and extension check, the magic-byte check, the archive-bomb check and the
   ClamAV scan all say CLEAN. "Used" includes opening it in ffmpeg, pdfjs, 7-Zip or a parser: the decoder is the target.
   **Quarantine staging is the one exception, and it is narrow:** a chunked upload may park its raw, still-unverified bytes
   (file-service chunk staging, ADR-262; Highlight upload chunks on the API volume, ADR-259 decision 15) while the file is
   being received, provided the bytes are never read, parsed, served, forwarded or executed, are bounded (never past the
   declared size, a cap on open sessions per user, swept after a short TTL), and the verdict still comes before anything
   else touches them. Staging is not "scan later": the request that completes the upload is refused unless the scan passes.
2. **Unknown is refused.** The scanner down, a timeout, an over-limit file, an unreadable verdict or a scanner that was
   never configured refuses the request (503 `ANTIVIRUS_UNAVAILABLE` or the zone's equivalent). A request is never accepted
   unscanned and never queued "to scan later". A scan failure is never logged with the file's name, bytes or link.
   **A file above the scanner's own stream limit may be scanned in overlapping windows that cover every byte, each within
   the limit, only by the isolated worker, and only if every window is clean: any window found, refused, errored, timed
   out or without a verdict refuses the whole file ([ADR-272](../docs/13-adr/adr-272-highlight-big-uploads-are-scanned-in-windows-and-more-limits-are-settings.md)).
   A window is never skipped, and a larger file is never "scanned" by its first window alone.**
3. **One scanner implementation per trust zone.** The file-service zone has `FileSecurityManager.runAllChecks`; another
   service needing a verdict calls file-service's `POST /api/v1/internal/files/scan` (service token, [rules/68](68-internal-surfaces-stay-internal.md)),
   it does not carry its own scanner. The isolated Highlight zone has its worker pipeline and `highlight-clamav`
   (sniff, ClamAV, ffprobe, retry then refuse), which must not hold the shared token. Never a new scanner, a new
   `clamscan` wrapper, a shell-out or an "antivirus optional" flag.
4. **Production refuses a switched-off scanner.** `CLAMAV_ENABLED=false` is a development convenience only: file-service
   refuses to boot in production with it, and no compose file, installer, workflow or env example may set it to false.
5. **Every entry point is in the guard, with its scan site, in the same change.** A new multipart interceptor, raw body
   mount, base64/bytes/NDJSON body field, import route or drive-upload action is added to the allow-list in
   `tools/__tests__/upload-entry-points-scanned.test.mjs` together with the file that scans it and a string that must still
   appear there. A text-only body names the cap constant that bounds it. An entry with no reason, or whose file or needle is
   gone, fails the build.
6. **The edge cap equals the parser cap, in both nginx files.** A route with its own `client_max_body_size` has the same
   value in `infra/nginx/locations.conf` and `infra/nginx/nginx.distributed.conf.template` ([rules/05](05-infra-rules.md)).
7. **Abuse tests, through the real entry point** ([rules/69](69-security-pass-on-every-change.md)): the EICAR test string
   (built at run time, never typed as one literal) is refused; wrong magic bytes for the declared type are refused; a
   zip bomb and a path-traversal entry are refused; the scanner down returns the refusal and stores nothing.
8. **A clean file is still opened far from everything of value, and its result is scanned again.** A tool that converts or edits a user's file
   on request (ffmpeg, poppler, qpdf, tesseract, 7-Zip, an image library) belongs in `claw-convert-worker`: no secret, no database, no
   internet, and file-service as its only caller. What comes back is scanned and checked before it is stored, because a result can carry
   what the input hid. Nothing else joins that network (`tools/__tests__/convert-worker-compose.test.mjs`;
   [skill](../skills/add-a-file-engine-or-format.md)). Unchanged: file-service reading a cleared file for its text, transcript or frames
   (rule 42), the isolated Highlight worker, and file-generation-service opening Office packages and ZIP projects with its
   own JavaScript readers, inside size limits.
9. **No waiver without the owner.** Skipping a path "because the file is trusted", "because it is internal" or "because
   it is small" needs a [rule 25](25-exceptions-and-waivers.md) waiver and a written owner decision. There is none today. Quarantine staging (rule 1) is a defined mechanism, not a waiver.

## Prohibited patterns

- A new upload, import or relay route that is not in the allow-list, or an allow-list entry added with a needle that was
  never wired ("TODO scan").
- Accepting the bytes, answering 200, and scanning afterwards or in a job.
- A trust-by-origin shortcut: a second service that "already got it from the browser" and skips the scan.
- A scanner call that swallows its error and continues, or a `catch` that returns the bytes anyway.
- A second ClamAV client, a `child_process` call to `clamscan`, or a scanner toggle that is not file-service's own.
- Decoding, probing or transcoding a user byte before the verdict, to "check what it is".
- Setting `CLAMAV_ENABLED=false` in a compose file, an installer, a workflow or `.env.example`.

## Correct pattern

```bash
# Before writing a new place that takes bytes:
skills/add-an-upload-path.md                 # reuse ingestFiles / useChunkedUpload and /files/upload* when you can
# The scan, from another service (service token):
POST /api/v1/internal/files/scan             # file-service: filename + magic bytes + bomb + ClamAV, fail closed
npm run knowledge:test                       # upload-entry-points-scanned.test.mjs: red until the entry is listed
```

## Mechanism

- `tools/__tests__/upload-entry-points-scanned.test.mjs` (`npm run knowledge:test`, CI `ai-native-os`) walks every
  `apps/*/src` file for multipart interceptors, raw body parsers, `RawBodyRequest`, base64/bytes/NDJSON body fields, import
  routes and drive-upload actions; fails on an unlisted hit, a stale entry, an entry without a reason, a scan site whose needle
  is gone and a text-only entry whose cap is gone. The same file asserts that file-service refuses `CLAMAV_ENABLED=false` in
  production, that no compose file, installer, workflow or env example sets it to false, and that every upload route's nginx
  cap is equal in `locations.conf` and the distributed template.
- `tools/__tests__/internal-controllers-guarded.test.mjs` keeps the scan endpoint behind the service token.
- The abuse tests of each scan site, named in [context/upload-entry-points.md](../context/upload-entry-points.md).

## Related

[skills/add-an-upload-path.md](../skills/add-an-upload-path.md) · [skills/secure-every-change.md](../skills/secure-every-change.md) ·
[skills/security-review.md](../skills/security-review.md) · [rules/08](08-security-rules.md) · [rules/21](21-security-and-secrets.md) ·
[rules/42](42-attachment-understanding.md) · [rules/68](68-internal-surfaces-stay-internal.md) · [rules/69](69-security-pass-on-every-change.md)

## Enforcement

- Mechanism: `tools/__tests__/upload-entry-points-scanned.test.mjs` - every entry point is listed with its scan site.
