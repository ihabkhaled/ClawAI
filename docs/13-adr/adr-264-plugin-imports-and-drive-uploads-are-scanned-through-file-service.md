# ADR-264: Plugin imports and Drive, OneDrive and SharePoint uploads are scanned through file-service before use

- Status: Accepted (2026-12-03, owner order: "every byte anyone can hand us is scanned by ClamAV plus the multi-check
  pipeline, 100 percent"). Built and tested; deploy state is in the QA record.
- Amends: [ADR-186](adr-186-plugins-are-imported-from-github-or-an-upload-as-inert-reviewed-documents.md) (an import read the
  archive with no verdict) and [ADR-262](adr-262-every-byte-path-of-file-service-is-scanned-and-the-scan-is-callable.md) (the
  first callers of its `POST /internal/files/scan`).
- Rules: [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), [rule 69](../../rules/69-security-pass-on-every-change.md).
- QA: [plugin-workspace-byte-paths-scanned](../qa-evidence/2026-12-03-plugin-workspace-byte-paths-scanned.md).
- Code: `apps/claw-plugin-service/src/modules/plugin-import/` (`clients/file-scan.client.ts`, `managers/import-scan.manager.ts`),
  `apps/claw-workspace-service/src/common/utilities/` (`file-scan-client.utility.ts`, `outbound-upload-scan.utility.ts`) and the
  three drive adapters.

## Context

The audit of 2026-12-03 found two byte entry points outside file-service that read or relayed bytes with no verdict.
`POST /plugins/imports/preview/upload` (plugin-service) unpacked a user's `.zip` / `.tgz` in memory and parsed it, and the GitHub
preview parsed every file a user's repository returned. `UPLOAD_ONEDRIVE`, `UPLOAD_SHAREPOINT` and `UPLOAD_DRIVE`
(workspace-service) carry the file as base64 or text inside a JSON action draft and relay it to Microsoft or Google under
ClawAI's OAuth app. Rule 73 says one scanner per trust zone and that another service asks file-service for a verdict
instead of carrying a scanner; ADR-262 built that route.

## Decision

1. **Both services ask file-service**, `POST /api/v1/internal/files/scan` with `Authorization: Service <token>`, through a
   small client each (plugin-service: `fetch` behind the shared URL guard with the declared host, like its quota client, not
   the shared `httpRequest`, which logs one line per call and the parse error; workspace-service: `guardedFetch`, the door of
   its other internal calls). Both are quiet on success. `FILE_SERVICE_URL` is the existing shared `.env` value (plugin-service reads it now;
   default `https://file-service:4006`). No new variable, no new scanner, no new network edge beyond claw-network.
2. **One verdict, fail closed.** Only `200 { clean: true }` is CLEAN. `422` or `clean: false` is a verdict on the bytes
   (`FILE_SECURITY_CHECK_FAILED`). Everything else (the scanner down, a timeout, a refused connection, 401/404/5xx, an
   unreadable body) is no verdict (`ANTIVIRUS_UNAVAILABLE`, 503, retryable) and is refused all the same. A 422 is a refusal
   whatever its body (a non-JSON 422 is not an outage), and a 413 (too large to scan) is a refusal too. These are the codes every
   upload surface already answers, so the frontend shows its existing translated texts: no new user string, no new locale key.
   No log line or answer carries a host, a signature, the bytes or the file name.
3. **plugin-service scans before any reader or parser.** The raw archive (after the plan gate, before `readArchive`) is scanned
   whole: ClamAV opens zip and tgz, so what is inside is covered without unpacking it first. It goes under a neutral name chosen
   from the magic bytes, never the user's file name. The files a GitHub import fetched (at most 150 text files, 5 MB) are each
   scanned as `plugin-file.txt` / `text/plain`, four at once, the first bad verdict stopping the rest, before the manifest
   parser sees any of them. An empty file is skipped (file-service refuses an empty body and there is nothing to scan; one
   empty file in a repository must not make the import impossible), identical bytes are scanned once (a bounded in-memory
   memory of CLEAN verdicts keyed by a SHA-256 of the bytes, at most 500 entries for 5 minutes, never a refusal or an outage,
   never a name), and a refusal of the bytes outranks an outage seen at the same time. An empty upload is not scanned: the
   archive reader refuses it as an empty upload, as before. `confirm` installs the stored draft and adds no scan: its bytes were scanned when the draft was made
   and its checksum is verified again.
4. **workspace-service scans at two points, one helper.** `scanOutboundBytes` runs in the three adapters on the exact buffer
   about to be sent, after their size check and right before the relay (the authority: approval, bulk approval and chain
   steps all end there), and `assertUploadDraftClean` runs when a draft is created or edited so a refused file is never
   stored. What is judged must be what is relayed: the name scanned is the last NON-EMPTY segment of the relayed path, and a
   name ending in a separator or a dot segment, or an empty or blank one, is refused (`evil.exe/` would otherwise be judged as
   `upload.bin` and stored as `evil.exe`); the declared type must be a well-formed `type/subtype` with optional parameters and
   no control character (a line break in it would inject a header or a part into the Drive multipart body). A bad name or type
   is refused even for an empty file; a file over 15,000,000 bytes is refused without a call; an empty file has nothing to
   scan. The extension blocklist therefore judges the real name. Clean draft verdicts are remembered for 5 minutes (at most 200,
   keyed by a hash of the bytes, name and type together, since the verdict depends on all three; not used by the adapters,
   which always ask). `POST /workspace/actions` and `PATCH /workspace/actions/:id` carry their own per-user budget of 30 a minute
   (`ACTION_DRAFT_THROTTLE`), because each upload draft costs a scan.
5. **What is not scanned, and why.** Gmail `SEND_EMAIL`, `REPLY_EMAIL` and `CREATE_DRAFT` build a `text/plain` message and
   never an attachment, and provider webhooks are capped, signed JSON text: neither is file bytes. Gmail inbound attachments
   already go through file-service's upload pipeline (`uploadInternal`); a refused or failed one is logged as a fixed line with
   the HTTP status only, never its file name or the refusal text (rule 73).

## Not chosen

- **A scanner in each service** (rule 73 item 3 forbids it) and **a shared client package**: hoisting the two small clients
  into `@claw/shared-utilities` would be cleaner but adds a new export, which crashes a running dev container; left as a
  follow-up for the lead.
- **Scanning only at draft time.** A draft can be edited, approved later, or come from a chain; only the adapter sees the
  bytes that actually leave.
- **Scanning the GitHub files inside one synthetic archive.** It would hide per-file names from the blocklist for no gain and
  needs a zip writer; the per-file calls are bounded (at most 150, four at once, behind a 10 a minute throttle).

## Consequences

- An import preview and an approved drive upload cost one extra internal call (one per distinct fetched file for GitHub). While
  file-service or ClamAV is down they answer 503 `ANTIVIRUS_UNAVAILABLE`, like uploads; the runbook
  ([runbook-clamav-unreachable](../11-runbooks/runbook-clamav-unreachable.md)) applies.
- The scan route must accept a JSON body of about 21 MB (15 MB decoded as base64); the callers send at most 5 MiB (plugin
  upload) or about 5.4 MB (Graph 4 MiB cap), and Drive text content up to the 15 MB ceiling.
- Deploy order: file-service first (the route), then plugin-service and workspace-service. Before the route exists the callers
  fail closed with 503, which is the safe direction.
