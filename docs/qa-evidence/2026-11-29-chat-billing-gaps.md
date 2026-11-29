# QA evidence - chat-billing-gaps

Batch: chat-billing-gaps
Date: 2026-11-29
Commits: not committed; the fix(billing) commit that adds this record
Verdict: PARTIAL

Four billing gaps in chat-service, each reproduced with a failing spec before the fix (22 of the first 35 new cases
failed on the old code). The same specs showed three more leaks: a Compare lane hold left open by the provider-key
pre-flight and by the plan notice, and a media lane retry that ran on an already released hold, so its answer was
free.

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `internal-generate-quota`, `lane-timeout-billing.chokepoint`, `compare-lane-hold-release.chokepoint`, `chat-review-plan-gate` specs: 35 / 35 (22 failed before). Undoing the two deadline hand-offs fails all 6 timeout cases                                                                                             |
| L02  | Typecheck, lint and build (touched workspaces)                          | NOT_RUN        | `npm run typecheck` exit 0, `eslint --max-warnings 0` exit 0 and prettier check clean on the 20 changed TS files. `npm run build` was not run on the host: left to the pre-push gate                                                                                                                                      |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The dev `claw-chat-service-1` container is down: its build fails with `Property 'HIGHLIGHT_MODELS' does not exist on type 'typeof PaygSurface'` (stale shared-types in the container). Rebuild was not allowed. Close: rebuild, then run the four branches with local test users                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Same dead dev container, and no browser window was allowed. Close: after the rebuild, check the muted judge badge for a refused pick and a timed-out Consensus candidate                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | Needs the running stack (same reason as L03)                                                                                                                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Specs only: administrator, allow-list, cost-class and deny-all plans in `chat-review-plan-gate.spec.ts`. No live account of each tier was used. Close: L03 with a Free, a paid and an admin user                                                                                                                          |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No layout or frontend file changed                                                                                                                                                                                                                                                                                        |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs the running stack (same reason as L03)                                                                                                                                                                                                                                                                              |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | Per spec: both internal paths record once; timed-out Consensus, plugin and media lanes abort the provider call; a breaker-blocked lane releases its hold at once; picked judge and critic are refused off plan while the platform default judge and automatic critic run on a plan that allows no model                   |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Rule per surface written beside the one constant that drives it and in the service guide; `settled: false` counts once; an aborted call with no usage is released `TIMEOUT`, finished rounds stay billed (spec asserts 1 finalize, 1 usage record, no second hold); residual platform cost is in the billing threat model |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full chat-service suite: 407 files, 5663 tests passed (baseline 403 / 5628). One run had one 500 ms timing spec at 811 ms under load (`speakable-markdown-parity`, untouched file); alone 68 / 68 and the next full run passed                                                                                            |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | Abuse cases are specs through the real chokepoint (off-plan reviewer, unpriced reviewer, auth outage fails closed, free retry on a released hold). `npm run security:check` and the GitHub alert read were not run: this agent was told never to run git. Close: the lead runs it before landing                          |
| L13  | Performance and accessibility                                           | NOT_RUN        | Not measured. A user-picked reviewer adds one entitlements read, one exposure read and one price read (plus a cost class on cost-class plans) before its call; the platform default adds none                                                                                                                             |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No frontend key added. The two new stored judge and critic refusal sentences are English, like the existing stored judge summaries                                                                                                                                                                                        |
| L15  | Docs, knowledge delta and GitHub gates read                             | NOT_RUN        | Chat service guide, chat `CLAUDE.md` and billing threat model updated. `knowledge:build` and the GitHub gates were not run (no git, nothing pushed). Close: the lead does both when landing                                                                                                                               |

## Findings

1. Neither internal generate path recorded token usage. Fixed for `LIVE_ENHANCE` and `HIGHLIGHT_MODELS`, the surfaces
   that check the quota; once per settled call.
2. A timed-out Consensus candidate, and a timed-out plugin or media Compare lane, kept their provider call running.
   Fixed with `AssembledContext.callAbortSignal`; the media loop now cancels its generation without stopping the other
   lanes of the same message.
3. A breaker-blocked Compare lane left its hold to the sweeper. Fixed for every exit before the provider
   (`withCallerHold`).
4. Normal chat's picked judge and critic had no plan or price check. Fixed; platform picks are not checked.
5. Found by the same specs: the media loop's retry without tools reused a released lane hold, so that answer was never
   charged. Fixed: a used caller hold is never reused.

## Lead round (2026-11-30)

- Found on the local stack: deleting a thread while its Compare was still running crashed chat-service (unhandled
  rejection from the failure path's own write; the same code is on `main`). Fixed with `storeRunFailure`; the new
  spec failed before the fix (2 of 2) and passes now. Chat suite after it: 410 files, 5697 tests passed.
- Compare, Consensus, Escalation and the chat judge keep billing a stand-in rate as before: a read-only production
  check found 12 working models with only a stand-in rate that the new rule would have refused.

## Open gaps

- L02 build, L03 to L06, L08, L12, L13, L15: owner of the landing step. The dev chat container needs a rebuild first.
  No live provider call was made; spend 0.00 USD.
- An aborted buffered call reports no usage: the provider may charge ClawAI for it. Upstream stop in ollama-service and
  llamacpp-service was not checked.
- Internal generate does not cap output to the quota left. `THREADS` and `WORKSPACE_ACTION` move no token quota.
- The automatic critic can be a paid cloud model on any plan, billed to the user's credit (owner decision).
- The vision helper's own timeout still leaves its call running (existing design, it settles its own hold).
- No test data was created.
