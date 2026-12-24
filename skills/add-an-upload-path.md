# Skill — Add a place that takes user bytes, or change one

**When you need this**: a new button, route, import, recorder, drive action or link source can hand the platform bytes
(a file, an audio chunk, a base64 string, an archive, a URL it will download), or an existing one changes how it reads them.
Every such place is scanned before the bytes are used ([rule 73](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)),
and `tools/__tests__/upload-entry-points-scanned.test.mjs` fails until the place is listed with its scan site.

**Related**: [`rules/73`](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) ·
[`rules/42`](../rules/42-attachment-understanding.md) · [`rules/68`](../rules/68-internal-surfaces-stay-internal.md) ·
[`rules/69`](../rules/69-security-pass-on-every-change.md) · [`secure-every-change`](secure-every-change.md) ·
[`security-review`](security-review.md) · [`context/upload-entry-points.md`](../context/upload-entry-points.md) ·
[`add-an-archive-format`](add-an-archive-format.md) · [`add-a-file-engine-or-format`](add-a-file-engine-or-format.md) · [`add-a-new-service`](add-a-new-service.md)

## When NOT to use

- A signed webhook or a JSON message that carries only text: it still needs a cap and a text-only entry in the guard, but no scan.
- A file the platform itself made (a generated image, a rendered PDF) that never leaves the service: it is stored through
  file-service's `storeSiblingBytes`, which scans.

## The order

1. **Reuse before you build.** A new file input in the UI calls `ingestFiles` (the composer) or `useChunkedUpload`
   ([`hooks/files/use-chunked-upload.ts`](../apps/claw-frontend/src/hooks/files/use-chunked-upload.ts)), which end at
   `POST /files/upload` or `/files/upload/chunked/*` in file-service. Do not add a second route that takes the same bytes.
   The mask editor and the feedback attachments are single-shot base64 to `/files/upload`: a new one follows them or the
   chunked path, never a route of its own.
2. **Route it through file-service when the bytes become a file.** The row, the scan and the extraction are one pipeline
   ([rules/42](../rules/42-attachment-understanding.md)). The chat then carries a file id, never bytes.
3. **Another service must take the bytes?** Do not copy the pipeline and do not add a scanner.
   - A file-service route is not an option and the bytes are small enough to send: call
     `POST /api/v1/internal/files/scan` (service token, [rule 68](../rules/68-internal-surfaces-stay-internal.md)) with the
     bytes, the filename and the declared type, before the first read; refuse on anything but CLEAN, and on any error.
   - The bytes are large and the decoder is hostile (video, audio, archives of media): use the isolated-worker pattern of
     [ADR-259](../docs/13-adr/adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md): the worker holds
     its own token and clamd, sniffs, scans and probes, retries and refuses. Never give such a worker the shared token.
4. **Scan before the first read.** Order inside the handler: size cap, then the verdict, then decode, parse, store or relay.
   Nothing logs the file name, the link or the bytes. A scan error (unavailable, timeout, over the limit) refuses the request;
   it never falls through, and it never queues the bytes to scan later.
5. **Bytes fetched from a URL** (a link source, an HLS segment, an imported repository): download to a scratch file under
   a hard byte cap and time cap, scan that file as in step 3, and only then hand it to ffmpeg, 7-Zip or a parser.
6. **The nginx cap, in BOTH files.** A route that needs more than the global 75 MiB, or less, gets its own `location` with
   a `client_max_body_size` equal to the parser's limit, in `infra/nginx/locations.conf` AND
   `infra/nginx/nginx.distributed.conf.template`; list it in the guard entry's `nginx` field. Regex locations sit before the
   prefix they would otherwise fall under. nginx bind-mounts single files: restart it after editing, a reload serves stale
   ([rules/05](../rules/05-infra-rules.md), `runbook-nginx-stale-config`).
7. **List it in the guard**, in the same change. Add the file the discovery finds (a controller with the interceptor, the DTO
   with the bytes field, the bootstrap with the raw mount, the adapter with the upload action) to `ALLOW_LIST` in
   `tools/__tests__/upload-entry-points-scanned.test.mjs` with `scanSite`, a `needle` that is the real scan call, an `anchor`
   (the method name) when the file is big, and a `reason`. Bounded text only: `{ textOnly: true, cap }` naming the cap constant.
   Run `npm run knowledge:test` and watch your entry go from red to green; never loosen a needle to make it pass.
8. **Abuse tests through the real entry point** ([rule 69](../rules/69-security-pass-on-every-change.md)), written first:
   - the EICAR test string, assembled at run time from two halves (never one literal in a file) is refused and nothing is stored;
   - a file whose bytes do not match its declared type is refused;
   - a zip bomb, a path-traversal entry and a nested archive over the depth limit are refused (archives);
   - the scanner down returns the refusal (503 `ANTIVIRUS_UNAVAILABLE` or the zone's code) and stores nothing;
   - over the cap is refused before the scan; another user's id cannot read the result (IDOR); free plan, no plan, no login.
9. **Maps and docs** ([rule 63](../rules/63-docs-move-with-code.md)): the row in
   [`context/upload-entry-points.md`](../context/upload-entry-points.md) (UI, route, nginx cap, controller, scan site,
   status), the service's `CLAUDE.md` and service guide, `docs/03-architecture/api-security-checklist.md` if the route is new,
   the frontend `CLAUDE.md` if a new input appeared, an ADR if a trust zone or a scanner moved.
10. **QA and security record**: `npm run qa:evidence:new -- <slug>`; lane L12 (security) carries the abuse tests and the
    commands, L13 the numbers for the biggest allowed file. SKIPPED is never PASS.

## Failure modes

- **The route "already got it from the browser".** A second service that takes bytes the first one scanned still needs the
  verdict at its own door, unless the bytes only arrive by file id from file-service (then list it with that scan site).
- **A needle that is true everywhere.** `runSecurityChecks` appears in `files.service.ts` many times: anchor the entry to the
  method (`anchor: 'async extractText('`) so another method's scan cannot satisfy it.
- **Scanning after the work.** Extracting text, probing with ffmpeg or unpacking an archive before the verdict runs the
  decoder on the hostile bytes: that is the attack.
- **A cap in nginx only.** The service parser has its own limit (`useBodyParser('json', { limit })`, `raw({ limit })`); both
  must agree with the entry's `nginx` value or a big body fails with a 413 from the wrong layer.
- **`CLAMAV_ENABLED=false` copied from a dev note.** Production refuses it, and the guard fails any compose file, installer,
  workflow or env example that sets it.

## Definition of done

- [ ] The new place is in `ALLOW_LIST` with its scan site, and `npm run knowledge:test` is green for it.
- [ ] The abuse tests above exist and ran through the real entry point; the verdict is recorded in lane L12.
- [ ] The nginx cap equals the parser limit in both nginx files, when the route has its own.
- [ ] The `context/upload-entry-points.md` row, the service docs and the frontend notes are updated.
- [ ] Nothing logs a file name, a link or bytes; a scanner error refuses.
