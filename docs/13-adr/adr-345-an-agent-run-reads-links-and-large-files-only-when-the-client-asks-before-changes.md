# ADR-345: An agent run reads links and large files only when the client asks before changes

**Status:** Accepted, 2026-12-30

## Context

A pasted link and an attachment too large for the model did nothing useful in an agent run. Both put text written by
others into a run that may write files. The guard against that lives in the client: a conversation marked as holding
outside text makes every later change ask. The server cannot know whether a client enforces it.

## Decision

- A new optional start field, `outsideReading`, advertised in the runtime `startFields`. A client sends it only after it
  has marked the conversation, and never in bypass mode.
- Pasted links are read by the server only for read-only, non-sub-agent runs, from the typed words with an explicit
  `http(s)://`, and never on a local-only turn.
- Large attachments are read in parts on the first turn of any run that declared the field, and the notes are kept on
  the first message.
- The stored answer says `outsideTextUsed`, so a reopened conversation stays guarded.
- No tool, permission or approval rule changes. Without the field nothing changes.

## Consequences

- A write run with an attachment now asks before changes even when the file was small.
- Part-reading calls are billed to the user like any other call of the run: each one is admitted on the token window,
  stopped with the run and counted in its totals. Notes are used only once stored, so a later turn sees what the first saw.
- Rejected: reading links in write runs (they have `workspace.web`, which is approved per call), and having the server
  decide alone, because older clients would not guard the text.

Details: [chat service guide](../04-backend/service-guide-chat.md).
