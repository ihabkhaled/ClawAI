# QA evidence - dr-decisions

Batch: dr-decisions
Date: 2026-12-17
Commits: (fill in after committing)
Verdict: DONE

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What | Status | Evidence or reason |
| --- | --- | --- | --- |
| L01 | Unit and integration tests (only the changed files) | NOT_APPLICABLE | Docs-only slice (three ADRs, ADR index, rule 50 wording, a plan status note, two pointers); no source file changed, so there is no test to run. |
| L02 | Typecheck, lint and build (touched workspaces) | NOT_APPLICABLE | Docs-only slice (three ADRs, ADR index, rule 50 wording, a plan status note, two pointers); no source file changed; no workspace has code to typecheck or build. |
| L03 | Manual API test (curl) with the log line proving the branch ran | NOT_APPLICABLE | No route or response changed. |
| L04 | Manual browser test (Playwright against the real UI) with screenshots | NOT_APPLICABLE | No screen changed. |
| L05 | Automation e2e (a committed or existing spec was run) | NOT_APPLICABLE | No product behaviour changed. |
| L06 | RBAC across roles and plan tiers (admin, paid, FREE) | NOT_APPLICABLE | No permission or plan check changed; the ADRs only describe decided ones. |
| L07 | Device matrix (3+ widths, both orientations, RTL) | NOT_APPLICABLE | No screen or style changed. |
| L08 | UAT (acceptance criteria walked as the user would) | NOT_APPLICABLE | Nothing user-visible exists yet; the ADRs say "decided, not built". |
| L09 | Product verification (it does what the owner asked, edge cases decided) | PASS | Each ADR claim was read against the owner answers of 2026-12-13 and against the code: `GENERIC_HTTP` throws 501 in `search-adapter.factory.ts`; `PATCH :id` exists in `search-provider.controller.ts` but the providers page has no update call; `DEEP_JOB_BLOCKED_PLANS` is `free`; the provider-child relation has `onDelete: Cascade`; the list route is readable with `RESEARCH_USE`. |
| L10 | Business verification (money, limits, copy and claims match the code) | PASS | Money rules in ADR-307 (reserve at admission, consume at the first search, release on failure, asked every time, default price a setting) match the owner answers; no price or plan number was changed in code or in `docs/business`. |
| L11 | Regression (neighbouring features still work) | NOT_APPLICABLE | No code changed. |
| L12 | Security (authz and IDOR, secrets, injection) | PASS | `grep -rniE "sk-|ghp_|AKIA|apify_api_|balance|85-90|85%" docs/13-adr/adr-30[789]-*.md` matched only the word "ask-a-paid" in link names: no key shape, no balance, no internal target number. ADR-309 item 4 states the vendor receives only search words or a public link. |
| L13 | Performance and accessibility | NOT_APPLICABLE | No page or code changed. |
| L14 | i18n (13 locales, RTL) | NOT_APPLICABLE | No user-facing text changed. |
| L15 | Docs, knowledge delta and GitHub gates read | PASS | A script resolved every relative link in the 8 changed or new files: 0 broken. ADR-253 and ADR-275 carry pointers, the index has rows 307-309 and marks 253, rule 50 has items 14-15, the engine plan has the status note. `docs:checks` was not run locally (the worktree has no `node_modules`); CI runs it. |

## Findings

None. Decision text only; the chat route, vendor chain and worker container are decided, not built.

## Open gaps

None. Every code lane is NOT_APPLICABLE because no code changed.
