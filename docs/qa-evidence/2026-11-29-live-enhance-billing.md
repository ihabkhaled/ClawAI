# QA evidence - live-enhance-billing

Batch: live-enhance-billing
Date: 2026-11-29
Commits: the fix(billing) commit that adds this record
Verdict: DONE

Live "Enhance" never worked: it billed under `LIVE_INTELLIGENCE`, a fixed-price surface, so the
credit service refused every token-priced reserve. Reproduced locally before the fix with the exact
internal call live-service makes: HTTP 402 `PAYG_PRICING_UNAVAILABLE`, administrator included. The
path also had no plan model check.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                     |
| ---- | ----------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Written first and seen failing (2 chat, 1 live). Full suites: chat-service 391 files / 5435 tests, live-service 95 / 929, auth-service 269 / 3789 (new surface spec), frontend i18n and billing 51 / 1624              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | typecheck exit 0 for chat, live, auth, frontend; `eslint --max-warnings=0` clean on every changed TS file in the four apps and shared-types; `npm run affected:shared-build` rebuilt the shared packages               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | `scripts/qa/live-enhance-billing.mjs` 3/3: admin Enhance call 200 "ok"; a Free user on gemini-2.5-pro 403 `MODEL_NOT_ALLOWED_FOR_PLAN`; auth log `reserve: ... provider=GEMINI model=gemini-2.5-flash-lite`            |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_APPLICABLE | No screen layout changed; the only UI change is one usage-page label, covered by the 13-locale type check and i18n specs                                                                                               |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | `scripts/qa/live-enhance-billing.mjs` is committed here and was run                                                                                                                                                    |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | Same live run: administrator allowed; a fresh Free user refused for a premium model before any hold. Paid tiers use the same `assertCanSendMessage` gate as chat                                                       |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout change                                                                                                                                                                                                       |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | The user's Enhance request now returns a model answer, billed to their wallet under its own usage line; a model outside their plan is refused with the plan message                                                    |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Owner approved enforcing plans on confirmed billing gaps. Enhance is billed per token like chat; not on the free credit allowance (new surfaces are excluded until decided)                                            |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Token-priced reserve, finalize and release unchanged; plan model access, exposure and quota apply before the hold. Workspace actions keep their own check and Threads jobs their budget (surface list in one constant) |
| L11  | Regression (neighbouring features still work)                           | PASS           | Other internal-generate surfaces are not gated (spec); full chat, live and auth suites pass; the Live fixed-price surface contract is unchanged (spec)                                                                 |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | Gate runs on the server before money moves; internal route keeps the service token; the live script prints status and code only; `npm run security:check` 7 PASS 0 FAIL                                                |
| L13  | Performance and accessibility                                           | PASS           | One send-gate check per Enhance call, the same chat already runs per message                                                                                                                                           |
| L14  | i18n (13 locales, RTL)                                                  | PASS           | `billing.credit.surface.LIVE_ENHANCE` added in all 13 locales with the type; frontend typecheck and i18n specs pass                                                                                                    |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Live service guide, chat, auth and live workspace notes, change note; `security:check` read GitHub alerts (0 open) and main CI was green before the push                                                               |

## Findings

1. Live Enhance refused every request (fixed-price surface). Fixed with `PaygSurface.LIVE_ENHANCE`.
2. Enhance had no plan model check. Fixed with chat's send gate.
3. Local dev: containers keep their own built shared packages; a new shared enum value needed the
   package copied in before the services started.

## Open gaps

- Production proof of an Enhance call needs the deploy.
