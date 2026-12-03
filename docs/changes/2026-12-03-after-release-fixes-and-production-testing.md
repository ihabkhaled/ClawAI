# After the every-byte release: gaps closed and production-testing fixes (2026-12-03)

The owner approved the post-release list. v1.268.1 was then walked on production (uploads, a Free Highlight job from an
uploaded video, Live, admin and research pages, phones, tablets, Arabic), and what failed was fixed in the same wave.
Rule: [rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).

## What changed, by area

| Area                                     | Change                                                                                                                                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/claw-file-service/**`, `docker/**` | ZIP uploads work in production (staging tmpfs owned by the service user; failures mark the file FAILED); `.exe` answers `INVALID_MIME_TYPE`; TS, FLV, QuickTime and other recording containers pass the stream scan; pdf.js evaluates nothing       |
| `apps/claw-live-service/**`              | per-user cap on open and queued upload bytes; Highlight scanner health row, status rows (migration `20261203140000`); a failed Live run stores and shows why; upload check logs one outcome line                                                    |
| `apps/claw-health-service/**`            | status components for the Highlight scanner and its signature age                                                                                                                                                                                   |
| `apps/claw-auth-service/**`              | changing to the same password is refused (`SAME_PASSWORD_ERROR`)                                                                                                                                                                                    |
| `apps/claw-memory-service/**`            | re-importing a classifier-masked memory is a duplicate                                                                                                                                                                                              |
| `apps/claw-research-service/**`          | runs list drops unused structured data; warnings are fixed sentences; Firecrawl v2 answer shape; no NUL on any research write                                                                                                                       |
| `apps/claw-frontend/**`, `packages/**`   | blob URLs are retyped before opening; upload surfaces never show server text; right-to-left tabs and selects; top bar and tap targets; marketing closing panels; Highlight upload progress; forced password redirect; translated toasts; 13 locales |
| `infra/**`, `scripts/**`, `tools/**`     | deployer recreates only the file-service ClamAV when its config changes, with a skip override; Highlight scanner starts clamd before freshclam so updates load; nginx chain-run timeouts and larger frontend header buffers                         |
| `docs/**`, `rules/**`                    | runbooks, ADR amendments, service guides and QA records for each item                                                                                                                                                                               |

## Known gaps, recorded

- The server does not refuse API calls from a user who still must change their password (needs an owner decision and an ADR).
- A client-supplied memory `sensitivity` can skip secret masking on create.
- Gemini hidden thinking is not recorded for ordinary chat, so its cost cannot be measured yet.

knowledge delta: the runbooks, ADR-259 and ADR-262 amendments, service guides, CLAUDE.md notes and QA records named in
this wave's commit; this change record.

Also: `package-lock.json` (one declared frontend dependency, already installed), `skills/add-an-archive-format.md`, the
regenerated routers (`CODEX.md`, `DEEPSEEK.md`, `GEMINI.md`, `GLM.md`, `KIMI.md`, `MISTRAL.md`, `QWEN.md`) and `wiki/**`.

## Second production pass (v1.268.2)

Uploads, a Free Highlight upload and the interface fixes were walked again on production. Fixed from that pass:

- Deleting an archive now removes everything extracted from it, nested archives included (it left the entries readable).
  A read-only production count found no orphaned entries.
- Upload speed names "per second" once.
- Right-to-left tables align their headers; the top bar title is readable on a phone in landscape.
- Research codes, warnings and download progress words are translated; stored server error text is no longer shown.
- Third pass: headers align on every plain table, the routing models table is translated, research read labels no
  longer repeat words, and user rows are shorter.

Still open, owner decisions: account deletion removes no files; the daily antivirus signature reload can show one
down bucket (see the ClamAV runbook); the paid research providers answering 402 and 429 need their accounts checked.
