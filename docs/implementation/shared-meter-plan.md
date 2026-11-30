# One meter for the web app and the coding agent

Owner order, 2026-11-30: the VS Code extension and CLI share one meter with the web app (tokens, requests, limits,
credit, online status, statistics, observability). Using up an allowance on one side shows and is enforced on the
other. Both repositories. Test every round.

## Measured before any change (local stack, throw-away Free user, one web send and one headless agent run)

| Finding                                       | Evidence                                                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The weekly limit does not stop the agent      | Week counter above its limit: web `429 QUOTA_WEEKLY_EXCEEDED`, headless run `completed`                                                                                   |
| Each agent run takes extra daily allowance    | Real tokens 2,864; enforced day counter moved by 6,974 (extra 4,110: the admission estimate is never settled). The billing page showed 3,327, enforcement 7,437 of 20,000 |
| Metered calls are counted twice in statistics | Each send wrote two finalized `weighted_usage_records` rows (463+463, 2,864+2,864); the daily ledger counted once                                                         |
| Agent use does not show the user online       | `last_seen_at` did not move during the run; the extension sends no heartbeat                                                                                              |
| The CLI signs in as a web client              | The headless run left a `WEB` session as well as its `VSCODE` one                                                                                                         |

Found in code by two read-only traces (file references in the trace reports), to be proven by the tests of each batch:
agent runs are not checked against the daily message limit (they still use it up for the web); a credit refusal ends a
run as `run.paused`, which no client treats as an end (the editor reopens the stream with no delay); AUTO is refused
on cost-class plans; Stop does not abort the running model call; agent runs publish no `message.completed`, so audit
usage and tracing miss them; direct research routes skip the plan's research gate; deleting a thread lowers the daily
chat and message counts; the extension shows no credit or free allowance and misreads quota refusal codes; no usage
row says which client made it.

## Batches

### M1 money (auth + chat), first

1. Admission of an agent run only reads: it refuses when any window (day, week, month) is used up and adds nothing.
2. Every Runtime V2 model call passes the same quota gate and output ceiling as a chat send, including the calls in
   flight on the replica (extend the lab admission seam; no second gate).
3. A run's first user message goes through the same daily message limit insert as the web; a replayed start counts once.
4. A metered call writes one usage row: quota finalize keeps counters and the daily ledger but skips the attribution
   row when the credit hold already wrote and settled one. A failed credit finalize still gets the attribution row.
5. A refusal mid-run ends the run with the same machine code the web gets.
6. AUTO runs are admitted only if routing receives the plan's allowed models and access mode (never skip the check).
7. Each paid call of a run has its own request id.

Acceptance: `scripts/qa/live-shared-meter.mjs` on the local stack. For one user: web and agent move every counter by
exactly their real tokens; day, week, month and message limits refuse both; one usage row per metered call.

### M2 one client dimension, presence, observability

1. `ClientSurface` = WEB, VSCODE, CLI, UNKNOWN, resolved by the server from the session row and carried as a signed
   access-token claim. Analytics only, never used for permission or price. Missing = UNKNOWN, never WEB.
2. `user_client_presence(user_id, client, last_seen_at)`: one row per pair; the 60 s throttle is per pair.
   `users.last_seen_at` stays the latest of all.
3. Nullable `weighted_usage_records.client_kind` (null = unknown). No historical backfill, no deletion of old rows.
4. Agent runs publish the usage event without content (the zero-retention shape), per run turn, for audit usage and
   tracing; memory learns nothing from it. Extension and CLI sign-ins publish the login audit event with the client.
5. Admin pages show which clients are online and split usage by client; the dashboard counts agent threads.

### M3 remaining shared gates

Research routes use the research gate; Stop aborts an agent model call (partial output billed as web Stop does);
daily chat and message counts survive deletes.

### E1 extension and CLI

1. While signed in and the editor is running: heartbeat every 60 s (and at sign-in/startup). CLI: only during an
   interactive run. Back off on errors, stop at sign-out or deactivate. No setting from workspace scope.
2. The CLI signs in once, labelled CLI, and ends any bootstrap session.
3. `run.paused` is an end state everywhere; no reconnect without delay or bound.
4. All quota and credit refusal codes read as limit messages in 13 languages with the upgrade or top-up action.
5. Show the same day, week, month, credit and free allowance numbers as the web billing page, refreshed after runs.

## Decisions taken (reversible)

- Online for the extension means signed in and the editor running, focused or not (the owner's words).
- Runners, routines and unattended CLI runs do not count as a person online.
- Per-member client splits are not added to organization (owner-visible) pages.
- Old doubled rows are left as they are; the QA record names the cut-over date.

## Not in this program

Neither side enforces `maxConcurrentRequests` or the monthly provider-cost ceiling today. Reported, not changed.

## Knowledge delta (planned paths)

`docs/03-architecture/universal-token-accounting.md`, `rules/46-token-quota-enforcement-and-window-integrity.md`,
`docs/04-backend/service-guide-auth.md`, `docs/04-backend/service-guide-chat.md`, workspace `CLAUDE.md` files,
`docs/06-data/` for the new column and table, an ADR, QA records, the extension's `docs/wiki/` pages, and
`scripts/qa/live-shared-meter.mjs`.

## M3 progress

- Done on the local stack (2026-11-30): daily chat and message counts survive deletes; the web search and web fetch
  plan allowance is enforced (ADR-238 part 3). The research gate on direct routes shipped with M2.
- Done on the local stack (2026-11-30): Stop on an agent run aborts the model call in flight across replicas; a
  hand-picked local model is priced as `OLLAMA`; Compare on AUTO research without access runs without research.

### Stop, as built

M3 above said "partial output billed as web Stop does". An agent call is buffered, so no partial output reaches
chat-service: a call the provider already had is finalized once on the prompt estimate with 0 output, and the same
tokens count against the quota. Before the hold nothing happens; a hold with no request sent is released once; an
answer that already arrived is billed on actual usage and is not saved unless the run had completed. The full table
and the ordering rules are in ADR-238 part 3 and the chat service guide, "Stop on an agent run".

Acceptance: `scripts/qa/live-shared-meter.mjs` and `scripts/qa/live-shared-meter-m3.mjs`. QA record:
[M3b](../qa-evidence/2026-11-30-shared-meter-m3b.md).

Known and not fixed here (older than M3): a replayed agent start answers `409 RUNTIME_REPLAY_CONFLICT` instead of
the stored acknowledgement, because the start fingerprint includes the new message id each time. It counts nothing.
