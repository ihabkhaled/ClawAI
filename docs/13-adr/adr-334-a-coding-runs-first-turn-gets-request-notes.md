# ADR-334: A coding run's first turn gets request notes from a platform-paid helper

**Status:** Accepted, 2026-12-29 (written 2026-12-30, after the code)

## Context

A coding run sent the user's words straight to the strong model. The owner asked for the request to be worked out
first, in any language, and for this to be on by default.

## Decision

On the first turn of a coding-agent run a planner model restates the request: language, goal, deliverables, web need,
file need and an open question. The result is added after the cached prefix as a block labelled as data.

- The platform pays (the research planner's candidates and metering). The user is not charged.
- A local-only run asks only an on-premise candidate. Trivial text is skipped.
- It never adds tools or permissions. Off, blank, slow, failing or unreadable leaves the run unchanged.
- It gets the words the user typed, passwords redacted, one line per field, and the call is aborted after the wait.
- Settings: `chat.agentRequestHelperEnabled` (on), `chat.agentRequestHelperMaxInputChars` (4000),
  `chat.agentRequestHelperTimeoutMs` (4000).

## Consequences

- One more platform-paid call per run, and up to the timeout of extra wait before the first turn.
- A wrong restatement can steer the model, so the block says the user's own words win.
- Rejected: a second turn-intent classifier, and using the restatement to grant tools.

Details: [chat service guide](../04-backend/service-guide-chat.md).
