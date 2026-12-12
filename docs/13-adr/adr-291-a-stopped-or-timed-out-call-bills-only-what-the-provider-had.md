# ADR-291: A stopped or timed-out call bills only what the provider had

**Status**: Accepted
**Date**: 2026-12-12

## Context

A review of every place a provider call can outlive the user's Stop or a lane deadline found money leaks, all at or
next to the billing chokepoint (`ChatExecutionManager`). The provider stream was already aborted in each case; the
leak was in what was billed and in work that kept running around the call.

1. A Stop that ended a streamed call before its first byte billed 0 prompt tokens, although the provider had the request.
2. A Compare lane deadline with no text shown finalized the hold (prompt billed, or 0/0) instead of releasing it as `TIMEOUT`.
3. A native Gemini lane threw `STREAM_CANCELLED` on Stop, which released the hold for free.
4. A call whose Stop landed before the request could leave was finalized at 0. That used a free-allowance slot.
5. The hosted and platform `web_search` / `web_fetch` calls ignored Stop while the research service worked, recorded
   usage for requests that never left, and started queued calls after the Stop.
6. A Compare lane with plugins ran the rest of a round's tools after Stop (lanes had no `userStopSignal`).

## Decision

1. **Sent is finalized, not sent is released.** A cancelled call that left the process is finalized on the prompt
   estimate with the streamed text as output. A cancelled call that never left carries `requestNeverSent` on its
   `LlmResponse`, and the chokepoint releases the hold as `CANCELLED` (`releaseNeverSent`), records no usage and takes
   no free-allowance slot. A lane deadline with no text delivered throws, so the hold is released as `TIMEOUT`. A lane
   deadline after text was shown, and a user Stop, stay billed.
2. **One Stop mechanism.** No new registry. Streaming runs, the Gemini native replay (now `replayBufferedAnswer`,
   shared with Ollama), buffered plugin and lab calls and the web tools all follow the thread key the run holds
   (`openCallStop`, `openStreamStop`, `followUserStop`); a lane's buffered branch goes through `underTurnStop` and
   `withCallDeadline`.
3. **Web tools listen.** `throwIfToolStopped` runs before a hosted or platform tool call is dispatched and again after
   it returns; the signal reaches the research-service request. A stopped call sends nothing, counts nothing and its
   answer is thrown away. Queued tool calls are not started after Stop (the runner is the single guard).
4. **Money rules are unchanged** (rule 37 items 20 and 22): a cancel still releases an in-flight hold that never
   reached the provider and gives the free slot back; a request the provider had is still settled.

## Consequences

- Behaviour changes in two existing tests: the Gemini native Stop returns a cancelled answer instead of throwing, and
  a Stop before the request leaves is released (was finalized at 0).
- Not covered: a Stop landing during a streaming lane's hold reservation (the key is registered after the hold; in
  production `admitLabCall` already refuses lab and Compare calls once the run is stopped); a vision helper under a lane
  deadline keeps its own deadline on purpose; plugin invokes and promised-search calls are not abortable; image and file
  generation run in their own services.
- Specs: `lane-stop-and-deadline-billing.chokepoint.spec.ts`, `compare-plugin-lane-stop.chokepoint.spec.ts`,
  `web-search-stop.chokepoint.spec.ts`, `web-tool-stop.spec.ts`, `chat-execution-stop-abort.manager.spec.ts`.
