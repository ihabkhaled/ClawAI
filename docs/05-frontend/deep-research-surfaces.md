# Deep research on every chat surface (frontend)

Companion of [deep-research.md](deep-research.md) (normal chat). Rule 59: Compare, in-thread Compare and the nine labs are surfaces
over the same chat, so the research dropdown on each one offers the same sixth entry, "Deep research", through the same guard.

## Which surface has the entry

One table, `DEEP_RESEARCH_SURFACE_SUPPORT` (`constants/deep-research-chat.constants.ts`), every row `true`:

| Surface                                                                                         | Where the dropdown lives                        | Row                 |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------- |
| Normal chat                                                                                     | `ComposerToolbar`                               | `CHAT`              |
| Compare                                                                                         | `app/(portal)/chat/compare/page.tsx`            | `COMPARE`           |
| In-thread Compare                                                                               | `in-thread-compare-panel.tsx`                   | `IN_THREAD_COMPARE` |
| Consensus, Escalation, Repair, Decompose, Best-of-N, Verify, Pipeline, Cost-Ensemble, Role Pack | `OrchestrationPageShell` (one place, nine labs) | `LAB`               |

`deep-research-surfaces-entry.test.tsx` fails when a component draws the "+" menu or the research chip without a flag from the table,
or when a lab page stops handing its `composer` to the shell.

## What a send carries

- `researchMode: 'DEEP_RESEARCH'` plus `clientRequestId` (one uuid per press of Send), and `confirmedPaid` with
  `confirmedPriceMicroUsd` after the paid confirmation. The three extras are `DeepResearchSurfaceFields` (`types/research.types.ts`),
  part of `OrchestrationResearchPayload`, so all ten request types accept them.
- Labs: `useOrchestrationComposer(disabled, prompt, selectedModel).sharedPayload` carries the mode; the page spreads the extras that
  `composer.guardedSend((extra) => send({ ...payload, ...extra }))` hands it. Escalation sets the mode on every step as it does for
  other modes (one selector, one job for the whole run); the request id and the price sit once on the request, never per step.
  Compare and in-thread Compare do the same through `useDeepResearchSurfaceSend` in their own hook.
- The model the guard checks is the first model the surface uses: the picked model (labs), the first lane (Compare), `null` when a
  surface auto-picks.

## The box before sending

`useDeepResearchSurfaceSend` wraps `useDeepResearchSendGuard` (the one chat uses): model and allowance warnings, the paid confirmation
every time, the refusal when there is no credit, a double press sends once. Its box (`DeepResearchGateDialogLazy`) is drawn once per
page: `OrchestrationPageShell` (from `composer.deepResearchGate`), the Compare page, the in-thread panel. The draft and the files stay
until the send goes out; the send happens after the user confirms.

## The accepted answer

Every surface answers a Deep research send with its usual accepted shape plus `deepResearch: true` (`DeepResearchAcceptedFlag`): the
job started, the user message and the progress card are already in the thread, and the models answer in minutes, not seconds.

- Labs and Compare: `useDeepResearchHandover().handOver(answer)` opens `ROUTES.CHAT_THREAD(threadId)`. The send hook hides that
  answer from the page (`withoutDeepResearchStart`), so the lab's poll never gets the thread id and its three minute backstop never
  starts, and no "waiting for answers" state is drawn.
- In-thread Compare: already in the thread. It refreshes the thread's messages, closes the panel and empties the composer (only now,
  so a refusal keeps the draft).
- A refusal with a `DEEP_RESEARCH_*` code reads in the words chat uses (`showToast.apiError(..., { translate })`, the code table of
  `api-error-message.utility.ts`), refreshes the dropdown's allowance, and keeps what the user typed. Any other failure reads as before.

## Tests

`hooks/chat/__tests__/deep-research-surfaces.spec.tsx` drives all eleven hook-backed surfaces through the same six cases (guard first,
paid confirmation and one request, send at once, hand-over, refusal keeps the draft, ordinary send untouched);
`orchestration-page-shell-deep-research.test.tsx`, `compare-page.test.tsx` and `in-thread-compare-panel.test.tsx` pin the box and the
flag where each surface draws them.

## The check covers every model

The send guard asks `POST deep-research/surfaces/preflight` once with every distinct model the surface will run (Compare lanes,
consensus models, escalation steps, the lead model). The box lists each weak model by name with its own warning, and warns when the
sum of all runs passes the remaining allowance. The server repeats the check at the send and refuses with
`DEEP_RESEARCH_ALLOWANCE_TOO_SMALL`, so the box is a preview, not the gate.
