# QA evidence - held-back-apps-widget-tools

Batch: held-back-apps-widget-tools
Date: 2026-12-25
Commits: the commit that adds this file
Verdict: PARTIAL

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | vitest: mcp-tool-snapshot + held-back, 2 files 62 passed (10 failed before the fix); mcp, admin-curation, runtime, platform-connections: 47 files 995 passed. Temporary config (oxc decorators) because Windows blocks SWC; removed after |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | tsc --noEmit plugin-service: 0 errors; oxlint --type-aware on the changed files: clean; prettier applied. Build not run                                                                                                                   |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | the fix is not deployed. The API proof on production ran on the build before it (see Findings)                                                                                                                                            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | no screen changed; API only                                                                                                                                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_APPLICABLE | no e2e spec covers vendor tool lists                                                                                                                                                                                                      |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_APPLICABLE | no permission or plan gate changed                                                                                                                                                                                                        |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | no screen changed                                                                                                                                                                                                                         |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | needs the release: list an own server with widget-only tools and see them absent                                                                                                                                                          |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | widget-only callback tools are dropped from every list; asserted for excalidraw and tldraw names in the integration spec, a call naming one throws and sends nothing                                                                      |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no money, limit or user-facing claim changed                                                                                                                                                                                              |
| L11  | Regression (neighbouring features still work)                           | PASS           | the four module groups in L01, 995 passed                                                                                                                                                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | npm run security:check: 7 PASS, 0 FAIL, 0 SKIPPED. Threat: a model calling a widget callback; tested through PluginInvokeService                                                                                                          |
| L13  | Performance and accessibility                                           | NOT_APPLICABLE | one in-memory filter over a tool list capped by size                                                                                                                                                                                      |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no user-facing text                                                                                                                                                                                                                       |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | plugin guide and go-live runbook updated; GitHub gates are read by the lead after the push                                                                                                                                                |

## Findings

- excalidraw and tldraw listed tools for their own widget, and they were offered to a model (behind the ask card). Fixed.
- Live API proof on production (build before this fix, QA account, own-server path, cheapest model, each call behind an
  ask card): drawio, imagekit-devtools, squarespace, structurizr pass. excalidraw and tldraw answer OK but nothing can be
  seen, because chat does not show the vendor's widget: not publishable.
- Open, not fixed here: a request worded "use the draw.io tool create_diagram ... give me the edit link" with the app
  attached was taken by the file-making turn, which made no file and never called the app.

## Open gaps

- L03, L08: lead, after the release. L04: not needed for this change. L15: lead, after the push.
