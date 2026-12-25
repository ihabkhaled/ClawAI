# Chat service: web research and no-tool runs in Runtime V2

Part of the chat service guide ([service-guide-chat.md](service-guide-chat.md)). It covers the two server cases that
kept the coding agent on the old chat engine
(the coding agent repository's
legacy chat retirement check list, rows 3, 9 and 10).

## Web research in an agent run (case 3)

**Why.** A run start accepted `researchMode`, checked the plan and stored it, but nothing searched.

| Point         | Before            | After                                                                              |
| ------------- | ----------------- | ---------------------------------------------------------------------------------- |
| A stored mode | ignored           | read-only run: researched once, before the first model turn                        |
| Path          | none              | `ChatMessagesService.runResearchForIntent`, the one the ordinary send uses         |
| Plan          | checked at start  | checked at start and again before the search                                       |
| Evidence      | none              | `metadata.research` on the run's first user message, read by every turn of the run |
| Failure       | silent            | `research_failed` narration, a note to the model, and the run goes on              |
| Cancel        | nothing to cancel | the run ends at once; no further research round; nothing is written back           |

- `RuntimeV2ResearchManager` owns no search of its own. Charge, quota, admin settings, the AUTO planner, narration and
  the `research_started` / `research_completed` events are the ordinary send's.
- **Read-only runs only (security).** A run that can change files or run commands is never given web text by the
  platform. The installed agent applies an edit without a question in its auto-edit mode, so a page that says "change
  this file" could be obeyed. Such a run stores `withheld`, narrates `research_failed`, and the model is told nothing
  was searched (AUTO: stored `not-needed`, nothing said). Its own web tool, if offered, works as before under the
  user's approval mode. Before this release nothing was searched for any run, so no run loses anything.
- A client sends `researchMode` only for a read-only run, and only when `startFields.emptyReadOnlyCatalog` is true:
  an older server advertises `research` too and drops it.
- A local-only run or thread keeps the research planner on local models, and a pasted internal link is reported as it
  is on an ordinary send.
- The outcome is stored as `runtimeV2Research`: `done`, `failed`, `withheld` (the run can write) or `not-needed`
  (AUTO). A stored outcome means the run is never researched twice.
- Web pages reach the model fenced as untrusted data, as in normal chat. In a read-only run every tool call that is
  not a read is refused by the server, whatever the page says. The catalog is fixed at the start: the same start sent
  again cannot drop `readOnly` or add a tool.
- Only the copy of chat-service that claims the run researches it.
- Deep research is still refused at the start.

**Limit.** A request already sent to research-service is not aborted by Cancel; its result is thrown away.

### A connected app's words stay off the web (2026-12-25)

**Before:** an agent run's AUTO research did not apply normal chat's check, so words about a connected app (an app's name,
your own repository or ticket) could go to a search vendor. **After:** the run asks the same check as normal chat
(`keepsOffTheWeb`): an app named or mentioned with @, your own work in it, or a follow-up to an answer that used an app.
Then nothing is searched; a link you wrote is still opened, and only the link is sent. An explicit Search is unchanged.
A search the model only promises is never run by an agent run. A sub-agent is a run of its own with a fresh history, so
its task text alone may name neither the app nor your work in it. A run start may therefore carry
`parentThreadId`, the thread of the run that started it: if the last question there is held, this run is held too. The
field only narrows: a thread that is not yours is never read and holds the run. Without it, only the task text is
checked. **No shipped client sends it yet** (the extension sends no research mode for a sub-agent, so nothing of ours
reaches this today). A server without the field refuses a start that carries it, so the server ships first.
If the app list does not answer, the run is not held back (same as normal chat).

Tests: `runtime-v2-research.connected-app.spec.ts`, `runtime-v2-chat-turn.dto.spec.ts`.

## Runs with no tool (cases 9 and 10, untrusted workspaces)

**Why.** A plain question, a helper call (advisor, summary, hand-off) and an untrusted workspace have no tool to offer,
and a run start needed at least one.

| Point                  | Before  | After                                                              |
| ---------------------- | ------- | ------------------------------------------------------------------ |
| `toolDefinitions: []`  | refused | accepted only with `readOnly: true`                                |
| Prompt                 | n/a     | says the run has no tools, instead of the tool protocol            |
| A made-up tool request | n/a     | refused; one repair turn; then the run fails. No invocation exists |

Every other run still needs at least one tool. A client that always sends tools sees no change.

## Chat questions: connected apps, files and media (2026-12-25)

**Why.** A V2 run called the model directly, so a typed "make me a PDF", a connected app or a media request was answered
with text. Normal chat does all three. That blocked moving chat questions to Runtime V2.

**Before:** text only. **After:** a run started with `readOnly: true` and `chatTurn: true` gets what a chat turn gets.
The protocol answer names `chatTurn` in `startFields`; the extension marks every question that writes nothing, and
keeps it on the older engine (reason `chat-features`) where the server does not name the flag. Helper calls (advisor,
summary, hand-off, SDK image reading) send no flag and are unchanged. Deploy chat-service before agent-service.

`RuntimeV2ChatTurnManager` owns none of the work (rule 59):

| Step           | Who does it                                                   | What the run does                                                             |
| -------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Reading        | `SurfaceFileTurnManager.readIntent` (routing's turn intent)   | one read per chat question, as chat reads every message                       |
| Files          | `FileTurnManager.handle`, then `ChatExecutionManager.execute` | a file reply ends the run; a new file goes to the file lane, run's Stop heard |
| Connected apps | `PlatformNeedManager.prepare`, then the plugin tool loop      | that turn has the app tools and not the workspace tools                       |
| Media          | the media tool loop                                           | the same, for a model that can call tools                                     |

- **Permission card (2026-12-25).** Before: a run never paused, so a change in a connected app was not made unless
  already allowed. After: a chat question sent with `approvalCards: true` (only with `chatTurn`) pauses on the same
  consent request the web card shows. Why: the owner wants allow once, always allow or refuse, then the work goes on.
  - Server: nothing new decides. plugin-service holds the request; the client answers on
    `POST /plugins/consent-requests/:id/decision` (JWT user, `PLUGINS_USE`); plugin-service spends one approval once,
    bound to user, call id, tool, target and argument hash.
  - Journal: `app.approval.requested` (requestId, appName, toolName, toolTitle, riskLevel, argsPreview, expiresAt,
    options) and `app.approval.resolved` (requestId, outcome). A reader from the start sees both again. A client that
    resumes from a cursor reads `GET /plugins/consent-requests?conversationId=`, as the web does after a reload.
  - Wait: `chat.pluginApprovalMaxWaitSeconds` (150, 15 to 150), shared with the web card; the request itself lapses
    after 2 minutes. Stop ends the wait. The `connect first` card is never raised for a run.
  - Without the flag (older extension, `@clawai`, headless, SDK): no pause; the change is not made and the answer says
    so.
  - **Outside text asks again.** The editor's open files, whatever the client puts around the typed words
    (`clientIntent` differs from the message: project rules, attached text) and any tool record an agent run left in
    the thread count as text the user did not write, so even an "always allow" change asks again.
  - Stop ends the wait on the server too (the run's Stop arrives on the call's own signal), and nothing runs after it.
  - Private runs: see below.
- **The answer says it holds outside text (2026-12-25).** Before: the stored answer carried `outsideTextUsed` only when
  an app, a tool or research had raised the run's flag, so an answer made from an attached file, a linked video or a
  memory looked clean to the client. After: it is decided as chat decides it (`outsideTextMetaPart`: `startsTainted` of
  the context, or what the answer's own tools brought), on the first answer, a written file and an answer that follows
  a tool step. Why: the client keeps the marker and asks before every later change. An agent run's TOOL rows are judged
  by the client's own rule (`toolRowsHoldOutsideText`, over the whole thread): the user's own reads, edits and commands
  do not mark; a web search, pull request thread, MCP server call, other-host command or link does, and so does a row
  whose origin cannot be told. A file, also a tool's screenshot, still marks. Of the memories only one
  stored as coming from outside marks; one of unknown origin, a context pack item or another chat does not mark by
  itself. What chat sends when a memory is made: after a turn and on a save from a chat it says outside, the user's own,
  or nothing when that cannot be told (`memory-origin.utility.ts`); a stored marker of normal chat never decides it. A failed read of
  these records never loses an answer or a save: the origin is left unsaid, and an engine answer is marked.
  Normal chat is unchanged (any TOOL row marks). Runs that are not chat questions are unchanged.
- **Web search (AUTO).** A question that names a connected app, the user's own work in it, or follows an answer that
  used one is not searched. Unlike chat, a link in such a question is not opened either.
- The answer is stored with the same keys chat uses (`pluginCalls`, `pluginNotices`, `outsideTextUsed`,
  `mediaGenerations`, the file card), so the web app shows the same cards. The extension shows the text.
- A failed app or media decision never fails the run: it goes on as a plain question.

**Not served yet.** Deep research (below); media for a model that cannot call tools (chat hands such a request to an
image provider, a run answers in text); "save this to my context"; the run's cost total counts the last call of an app
turn only (each call is still held and recorded).

### Private runs keep nothing (2026-12-25)

**Why.** The card's arguments, and all the model said, stayed in the run journal in Redis for up to an hour after a zero
retention run; a run whose server died kept its messages for good, because the purge waited for an end that never came.
**Before:** purge of the message rows at the end event only. **After:**

| What                       | Where it is while the run works                                   | When it is gone                                                       |
| -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| The card's arguments       | `chat:zero-retention:preview:<request>`, a 15 s lease renewed 5 s | deleted when the question ends; 15 s after its server died            |
| The run journal (`events`) | Redis, one hour                                                   | 2 minutes after the end, so the client can still read the answer once |
| The message rows           | Postgres                                                          | redacted at the end, and once more a minute later (a late write)      |
| The web stream's replay    | Redis                                                             | dropped at the end; the card is never sent there for such a run       |

- The journal event carries an empty `argsPreview` and `previewHeld: true`; `RuntimeV2StreamService` adds the text from the
  lease on its way to the owner, on any replica. Without a lease the text stays empty and the extension shows no card, so
  the change is not made. After a window reload a private run's open question is therefore not shown again.
- **Every end is covered.** `ZeroRetentionService` lists each private run at its start (`chat:zero-retention:open-runs`,
  ids only; a run that cannot be listed is refused) and looks at the due ones every minute on every replica. A run that
  is no longer active is purged and leaves the list only when the purge worked.
- **Limit.** A run whose server died in the middle still counts as active until its state runs out (one hour after its
  last step) or the client stops it; its rows and journal go then. The card's arguments go in 15 seconds.
- Proof: `zero-retention-run.redis.e2e.ts` on a real Redis (every key searched for the words).

### Deep research from a run (design only, a money decision)

The extension has no Deep research mode on either engine (`RESEARCH_MODES` stops at `SEARCH_EXTRACT`), so this does not
block the move. A run start still refuses it. Deep research is a separate paid job with an estimate the user accepts
(ADR-307), so adding it means: decide that an editor may start a paid job; extension `src/core/research-mode.ts` plus an
estimate card fed by the existing preflight; server `runtime-v2-start-carriers.utility.ts` letting it through for a
`chatTurn` run, and `RuntimeV2ChatTurnManager` handing the turn to `DeepResearchStartManager.start`, the manager chat
uses. No second job code.

Known limit: a provider error after a tool step makes the run ask again from the start, as chat's fallback does. A change is
not made twice (plugin-service's run ledger); a picture may be, within the message's media budget.

Tests: `runtime-v2-loop.chat-turn.spec.ts`, `runtime-v2-chat-turn.dto.spec.ts`; client `engine-parity.test.ts`.

## Long requests (2026-12-25)

**Why.** A run start took 32,768 bytes of `prompt`, so a long paste had to go to the old engine.
**Before:** 32,768 bytes. **After:** `RUNTIME_V2_PROMPT_CHARS`, the ordinary message limit (100,000 characters) plus
32,768 for the instructions the client adds. Counted in characters, like a message. The model window and the plan's
input limit still apply. The protocol answer names `longPrompt` in `startFields`; a client sends a long request only
then. Deploy chat-service before agent-service.

Test: `runtime-v2-long-prompt.dto.spec.ts`.

## Numbers

No new setting. The prompt ceiling is a security invariant in code. Time limits, research depth and retries are the existing research and runtime settings.

## How to check

From `apps/claw-chat-service`:

```bash
npx vitest run runtime-v2-research runtime-v2-loop.research runtime-v2-loop.no-tools runtime-v2-empty-catalog runtime-v2.store.no-tools --maxWorkers=1
# Real Redis (a throwaway one on this machine), the empty catalog included:
RUNTIME_V2_TEST_REDIS_URL=redis://127.0.0.1:<port>/5 npx vitest run -c vitest.runtime-v2.config.ts runtime-v2.redis
```

Live, not yet done: start a run with `readOnly: true` and `researchMode: SEARCH` and see the research steps before the
first answer; start a run with `readOnly: true` and an empty catalog and see a plain answer.

## The plan's monthly usage limit (REQ-QUOTA-001, 2026-12-24)

**Why.** A plan is limited by tokens and by real provider cost, whichever comes first. **Before:** only token windows refused.
**After:** when auth-service sends `quota.providerCostReached: true`, every place that uses `resolveQuotaHeadroom` refuses before
a provider is called with 429 `PROVIDER_COST_BUDGET_EXCEEDED`: the send gate (all chat surfaces), a lab or agent call, the
output ceiling, the follow-up search and the Deep research preflight. An agent run start passes auth's refusal through, and a
running run ends as `run.failed` with the same code. An absent field means not reached; administrators are never limited. It is
checked before the token windows because its wait is a month. A user's own credit does not lift it, as with token windows.
Neither the refusal nor the screen shows a cost, an amount or the ceiling.

A provider call that takes no credit hold and skips the send gate (read aloud) is refused at auth's credit hold with 402 and
the same code; the sentence is "Monthly plan usage limit reached" (`constants/payg.constants.ts`).

Tests: `access-control.provider-cost.spec.ts`, `quota-headroom.utility.spec.ts`, `runtime-v2-start.shared-meter.spec.ts`,
`runtime-v2-loop.shared-meter.spec.ts`, `payg-plan-limit-message.spec.ts`.

## The plan's per-call input limit (ADR-197, 2026-12-24)

**Why.** An agent run's prompt grows with every step, and a plan caps the input tokens of one platform-paid call.
**Before:** the prompt was sized from the model's window only, so auth refused a long run mid-way (`PLAN_CALL_LIMIT_EXCEEDED`).
**After:** just before each paid call of a run (turn, repair, correction) chat fits the prompt to
`plan.limits.maxInputTokensPerCall` of the entitlements, measured with the same figure the credit hold sends:

1. The oldest steps are left out; the run's task and the newest six rows stay.
2. The newest tool result is shortened, keeping at least 4,000 characters.
3. All but the task and the newest two rows are left out, then the rest and the result are shortened.

The model is told that steps were left out or cut, so it can read a smaller range again. No limit is raised.
Not fitted: administrators, local (credit-exempt) providers, a plan with no limit, and an auth-service that does not send
the field. If the system prompt and tool list alone are over the limit, the refusal stays. A call billed in the user's own
credit is fitted too, although auth does not limit it (chat cannot tell before the hold).

Tests: `runtime-v2-loop.input-limit.spec.ts`, `access-control.agent-input-limit.spec.ts`.

## GLM markup inside a native tool call (2026-12-24)

**Why.** GLM sometimes writes a call in its own template: `operation` arrives as
`search<arg_key>arguments</arg_key><arg_value>{...}`, or the pairs sit in the tool name.
**Before:** refused twice and the run ended with HTTP 422. **After:** the pairs are read back and the call is then checked
against the admitted catalog as usual. A value left open is taken only when it is a complete JSON object; anything else is
refused and goes to the one existing repair turn. Only the tool name and `operation` are read this way, so a file body that
quotes the markup is left alone.

Test: `provider-tool-translation.glm-markup.spec.ts`.
