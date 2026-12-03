# Every byte a user hands us is scanned; Highlight upload and admin hardening (2026-12-03)

**Owner order (2026-12-03, urgent):** "every byte anyone can hand us is scanned by ClamAV plus the multi-check
pipeline, 100 percent, everywhere, any single place a file is uploaded." Before this change the file-service upload
route was the only user-byte entry point that scanned. This record names every area that moved, so the knowledge
layer can trace it. Rule: [rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).

## What changed, by area

| Area                                                                                                              | Change                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/claw-file-service/**`                                                                                       | every byte route scans first (extract-text, transcribe-text/media/chunk, artifacts, chunked staging caps); `POST /internal/files/scan` and `/scan-stream`; OOXML macro and external-link check; SVG never inline; unique stored names; production refuses `CLAMAV_ENABLED=false`; `reasonCodes` on refusals                    |
| `apps/claw-live-service/**`                                                                                       | Highlight upload checked in the isolated worker with ClamAV (ADR-259); link source, HLS, recordings and browser audio scanned; stricter worker guard trigger; own-video picker and auto upload (ADR-260); daily tokens and pick turn (ADR-257); retention 4 h; migrations `20261203100000`, `20261203110000`, `20261203130000` |
| `apps/claw-plugin-service/**`, `apps/claw-workspace-service/**`                                                   | import upload and drive/OneDrive/SharePoint uploads scanned through file-service (ADR-264); name, media type and empty-file edge cases; throttles and a clean-verdict cache                                                                                                                                                    |
| `apps/claw-memory-service/**`                                                                                     | import caps, validation, time budget, duplicate and redaction handling                                                                                                                                                                                                                                                         |
| `apps/claw-llamacpp-service/**`, `apps/claw-ollama-service/**`                                                    | binary and ComfyUI weights pinned by sha256 and verified (ADR-263, ADR-261)                                                                                                                                                                                                                                                    |
| `apps/claw-research-service/**`, `apps/claw-chat-service/**`, `apps/claw-connector-service/**`                    | research list payload and refusal notes, request pinning and Ollama timeout (ADR-245), public share asset headers                                                                                                                                                                                                              |
| `apps/claw-frontend/**`                                                                                           | upload error messages by `reasonCodes`, chunked-upload fixes, admin Highlight Jobs tab with cursor paging, research runs polling, a11y and link fixes, pair page, 13 locales                                                                                                                                                   |
| `packages/shared-types/**`                                                                                        | Highlight error codes and upload types (additive)                                                                                                                                                                                                                                                                              |
| `docker/**`, `infra/**`, `scripts/**`                                                                             | `highlight-clamav` service and networks, ClamAV 1.5.5 digest pin for both scanners, `infra/clamav*`, nginx caps and scan-route timeouts, deploy order (file-service first), env preflight, scan proof script                                                                                                                   |
| `tools/**`                                                                                                        | guard `upload-entry-points-scanned`, cap equality, nginx scan timeouts, ClamAV config tests, deploy rehearsal                                                                                                                                                                                                                  |
| `rules/**`, `skills/**`, `context/**`, `AGENTS.md`, `CLAUDE.md`, `CODEX.md` and the other generated model routers | rule 73, skill `add-an-upload-path`, `context/upload-entry-points.md`, pointers in the routers                                                                                                                                                                                                                                 |
| `docs/**`                                                                                                         | ADR-254 to ADR-264, runbooks (highlight worker, ClamAV, upload scan proof), service guides, QA records for every track                                                                                                                                                                                                         |
| `.ai/**`, `.github/**`, `.gitattributes`, `wiki/**`                                                               | generated manifests and mirrors regenerated by `knowledge:build`, security note, line-ending rule for `infra/clamav-fileservice`                                                                                                                                                                                               |

## Decisions the owner made in this window

- ffprobe and the scan move to the isolated worker; ClamAV scans every upload before any decoder; never a shell.
- A limit we introduce must not cost the user a monthly job (`HIGHLIGHT_SOURCE_SCAN_LIMIT`).
- Both scanners run the same pinned ClamAV 1.5.5 image; the deployer starts file-service alone before its callers.

## Known gaps, recorded

- A compromised Highlight worker can still claim an unleased upload row and finish it; the controls are the hash
  handshake and the isolation (ADR-259 decision 16).
- No status-page row or alert for the Highlight scanner or stale signatures (runbook has the manual check).
- Native-speaker review of the new non-English strings is pending.
- Queued scan bytes per user are not capped (documented with numbers in ADR-259).

knowledge delta: rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md, skills/add-an-upload-path.md,
context/upload-entry-points.md, docs/changes/2026-12-03-every-byte-scanned-and-highlight-hardening.md, ADR-259 to
ADR-264, the runbooks and service guides named above, memory `feedback_every_upload_scanned.md`.
