# QA evidence - fail-toward-alert-on-a-lost-baseline-and

Batch: fail-toward-alert-on-a-lost-baseline-and
Date: 2026-12-06
Commits: df547a132, a69d82d5a, 3bfb39e42, the counter-cap follow-up of the same batch
Verdict: PARTIAL

Hardening of the watchdog host-auth detectors and the Postgres query redaction after the automated security reviews of
the watchdog explorer batch (see 2026-12-06-watchdog-explorer-host-collector-and-fail2ban.md for the feature itself).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | watchdog `vitest run src/watchers`: 52 files passed, 412 tests passed (2 files, 10 tests skipped by design); new cases: forged COMMAND=/USER= lines, standalone E string, dollar quotes, unclosed quote, lost baseline alerts, no dedupe cross-silencing, username flood keeps a real counter |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | watchdog `tsc --noEmit` and `eslint --max-warnings 0` on watchers/log, watchers/db-postgres, watchers/host: clean; `gates:receipt` recorded for the pushed tree (root, typecheck, test, build)                                                                                                |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_APPLICABLE | no API or route changed; the detectors read log lines and pg_stat_activity text                                                                                                                                                                                                               |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | no UI changed                                                                                                                                                                                                                                                                                 |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no user flow changed; the detector specs are the committed automation                                                                                                                                                                                                                         |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or route changed                                                                                                                                                                                                                                                                |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no UI changed                                                                                                                                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | the reviewer's scenarios are covered by unit tests; no live forged `logger -t sudo` line was sent on a host                                                                                                                                                                                   |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | a forged line can only add alerts or silence an identical finding; a lost baseline alerts instead of learning silently; the accepted residual risk (a local `logger -t sshd` can pre-learn a source) is written in ADR-276                                                                    |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or claim touched                                                                                                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | the full watchdog suite (107 files, 854 tests before this batch, same files green after) and the tooling tests (`service-fetch-url-guarded` 11 pass)                                                                                                                                          |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED on the feature batch; this batch closes four reviewer findings (sudo line forgery, query redaction, baseline fail-open, dedupe and counter reset)                                                                                         |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | counters are capped at 1000 entries; eviction only runs past the cap; no UI                                                                                                                                                                                                                   |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing strings changed                                                                                                                                                                                                                                                                |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | docs updated (watchdog CLAUDE.md, host auth detector table, ADR-276 residual risk); CI and the deploy of this commit have not been read yet                                                                                                                                                   |

## Findings

- A sudo line carries user-typed text; the first `; COMMAND=` is the command, the whole line is searched for `/etc/sudoers`, and a repeated field is flagged `auth-sudo-ambiguous-line` without narrowing any other check.
- A failed baseline load used to open the silent learning window; it now seeds an empty baseline.
- `$1` became `$$1` in the query shape; fixed.
- The failure map has a hard memory ceiling (five times the cap) so protected counters cannot grow it without bound (test: 6,000 protected accounts stay under 5,000).
- The sudo failure counters never evict an account one failure short of the threshold; a flood of one-off usernames is evicted first (test: 3,000 fake users, the real counter still fires).

- CI on the pushed batch failed twice and was fixed: CodeQL flagged the md5 password hash in the Postgres client (now scram-sha-256 only, refusal tested), and a flaky tailer test where a recreated file reused its inode (now also compares birth time; 5 repeat runs green).

- CI then failed on the coverage gate (statements 77.73% against 78%): new unit tests for the nginx config loader, the alert mailer and the RESP client lift the watchdog to 80.14% statements, 73.76% branches, 76.64% functions (111 files passed, thresholds enforced locally with the CI flags).

## Open gaps

- L08 live forged-line test on a host and L15 CI and deploy: close after the deploy (owner: lead).
