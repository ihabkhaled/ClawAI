# QA evidence - labs-cloud-models

Batch: labs-cloud-models
Date: 2026-11-29
Commits: (fill in after committing)
Verdict: PARTIAL

Scope: owner decision "the routing labs must allow cloud models". chat-service only: no frontend, auth,
schema, env or locale change. The lab hint copy already said a connected cloud provider works.

Every lane is filled in. PASS needs the command and its real output (or a path, a count, a
screenshot name). NOT_RUN and NOT_APPLICABLE need a reason. Verdict DONE is allowed only when no
lane is NOT_RUN or FAIL. A fabricated or assumed PASS is a prohibited sentence (rules/60, rules/49).

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ----------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | `npx vitest run` in apps/claw-chat-service: baseline before the change 401 files, 5577 tests passed; after it 403 files, 5628 tests passed. New: `lab-cloud-models.spec.ts` (real `ChatExecutionManager` at the chokepoint and all seven single-picker managers) and `access-control.lab.spec.ts` (real `AccessControlService`), plus 2 entry cases in `chat-messages.service.spec.ts`. |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `npm run typecheck` in apps/claw-chat-service exit 0; `npx eslint --max-warnings 0` on the 31 changed and new files exit 0. Formatting compared per file ignoring CRLF, and the differences fixed by exact path. `npm run build` was not run.                                                                                                                                           |
| L03  | Manual API test (curl) with the log line proving the branch ran         | NOT_RUN        | The dev chat container compiled the new files but is crashed: its image holds older shared packages, so `tsgo` fails with `TS2339: Property 'HIGHLIGHT_MODELS' does not exist on type 'typeof PaygSurface'` (4 errors, from the Highlight Studio change). `https://claw.local/api/v1/chat-messages/health` answered 502. A rebuild was out of scope. No money was spent.                |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | NOT_RUN        | Same crashed chat container (502), so no lab page can complete a run.                                                                                                                                                                                                                                                                                                                   |
| L05  | Automation e2e (a committed or existing spec was run)                   | NOT_RUN        | No committed Playwright spec runs a lab, and the dev chat service is down.                                                                                                                                                                                                                                                                                                              |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | NOT_RUN        | Not run against live accounts (service down). Unit tests only: cost-class plan, allow-list flags (primary, compare, judge), unexposed model, quota exhausted, unreadable entitlements, and the existing per-lab permission and feature cases.                                                                                                                                           |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | NOT_APPLICABLE | No frontend file changed by this batch.                                                                                                                                                                                                                                                                                                                                                 |
| L08  | UAT (acceptance criteria walked as the user would)                      | NOT_RUN        | Needs a running chat service and a real cloud lab run.                                                                                                                                                                                                                                                                                                                                  |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | All ten lab endpoints traced from `chat-messages.controller.ts` to `callProvider` / `streamCandidate`; the table below. Each of the seven formerly local-only labs is driven with a GEMINI pick in `lab-cloud-models.spec.ts` and every hop asks for `GEMINI/gemini-2.5-flash`. No lab had to stay refused. Image, video and file providers stay refused by the seven labs.             |
| L10  | Business verification (money, limits, copy and claims match the code)   | PASS           | Specs: admission before the hold, the admitted output cap held and sent, usage recorded with measured tokens, release on provider failure, no call on refusal, compare lane hold released, stand-in price refused (402), quota clamp with calls in flight, run ceilings 500 calls and 2,000,000 tokens. Worst case below. Not proven with a real wallet (see L03).                      |
| L11  | Regression (neighbouring features still work)                           | PASS           | Full chat-service suite 403 files, 5628 tests passed, including `orchestration-parity.spec.ts`, the PAYG chokepoint suites and the Highlight Studio internal-generate suites. A normal chat turn and its judge are asserted not to be admitted. Spec edits: two private method signatures and the shared access-control double.                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | NOT_RUN        | Partly run. `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. `node --test tools/__tests__/internal-controllers-guarded.test.mjs`: 48 pass. Abuse specs: hidden connector model in `models[]`, custom stage, judge; provider URL never stored or streamed. The rule 69 trial through nginx was not run (service down).                                                               |
| L13  | Performance and accessibility                                           | NOT_RUN        | Latency not measured (service down). Added calls by code: one entitlements read per lab model call, and once per target per run one more entitlements read, an exposure check, a cost-class read on cost-class plans and one uncached price read. Loops are bounded by the run ceilings. No UI change.                                                                                  |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | No locale or frontend key added. New server messages (`LAB_RUN_BUDGET_EXHAUSTED`, `LAB_RUN_STOPPED`) are English, like the other lab refusals, which the lab pages show as sent by the server.                                                                                                                                                                                          |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | Updated: `docs/04-backend/service-guide-chat.md`, `apps/claw-chat-service/CLAUDE.md`, `docs/03-architecture/billing-threat-model.md`, `context/chat-surface-parity-map.md`. `security:check` read the GitHub alerts: 0 code-scanning, 0 Dependabot, 0 secret-scanning open. CI has not run: nothing is committed. No ADR written.                                                       |

## Trace

| Lab                 | Cloud before this change                    | Entry targets                          |
| ------------------- | ------------------------------------------- | -------------------------------------- |
| Compare             | ran; no per-model plan or price check       | lanes, judge, critic                   |
| Consensus           | ran; no per-model plan or price check       | candidates (synthesis stays local)     |
| Escalation          | ran; no per-model plan or price check       | tiers                                  |
| Repair              | refused                                     | picked or target model                 |
| Verify              | refused                                     | picked model                           |
| Decompose           | refused                                     | picked model                           |
| Cost-Aware Ensemble | refused                                     | picked model                           |
| Role Pack           | refused                                     | picked model                           |
| Best-of-N           | picker refused; `models[]` ran unchecked    | picked model, else `models[]`          |
| Pipeline            | picker refused; custom stages ran unchecked | picked model, else custom stage models |

Already true on the shared chokepoint before this change: exposure check at dispatch, PAYG hold and
settle, release on a thrown call, token usage record, one request id per paid call.

## Worst case of one run

- At most 500 model calls and 2,000,000 prompt plus output tokens, admitted on the prompt estimate and
  counted at measured usage. Upper bound in money: 2 x the model's price per 1M output tokens (a model at
  15 USD per 1M output: 30 USD), and never more than the PAYG holds the user's credit can cover.
- Calls before retries, continuations, reading parts, plugin rounds and the media final step: Compare 11,
  Consensus 5, Escalation 5, Repair 1, Verify 8, Decompose 7, Best-of-N 5, Cost-Ensemble 4, Role Pack 3,
  Pipeline 5.
- Outside this bound: research-service searches, platform-paid planner calls and media generations, each
  under its own existing limits.

## Findings

- Confirmed, not fixed (not on a lab path): internal generate never records token-quota usage.
  `generateOnce` and `generateOnceStream` end in `settleInternalGenerate` -> `settlePaygHold` ->
  `finalizeCredit` only. The only callers of `finalizeQuota` are chat's `recordUsage`, called by the
  chokepoint and by Consensus synthesis. auth's credit finalize moves only the credit counters. So
  `LIVE_ENHANCE` and `HIGHLIGHT_MODELS` check a quota their calls never use up.
- Open, pre-existing: a Consensus candidate that passes its timeout keeps running and is billed; a Compare
  lane hold is not released when the provider circuit breaker refuses before the first attempt; normal
  chat's judge and critic have no per-model plan check.
- Limits: the in-flight quota count is per replica; Stop does not abort a buffered call already sent;
  Repair holds the Stop key only while reading or continuing; a lab resubmitted by hand is a new run.
- Behaviour change: parallel lanes of a user close to a token limit are now shortened or refused instead of
  each spending the whole remainder, and local lab calls are quota-checked per call.
- When every candidate of Best-of-N, Cost-Ensemble or Role Pack is refused, the stored error is the lab's
  general "no candidate" sentence, not the credit or quota reason.
