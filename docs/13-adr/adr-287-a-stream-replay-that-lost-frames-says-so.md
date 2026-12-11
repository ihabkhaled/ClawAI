# ADR-287: A stream replay that lost frames says so

**Status**: Accepted
**Date**: 2026-12-11

## Context

A thread's replay buffer is a Redis list capped at 100 frames (ADR-077). A long answer is far more than 100 frames, so
a reload or a reconnect often got only the tail. Nothing said so, and the page drew an answer with a silent hole.

Two related paths lost frames the same way:

- A fresh send connects with `?replay=false`. Its reconnect reused that URL, so the server replayed nothing at all.
- The 15 s heartbeat has no id, so Nest numbered it from its own counter and the browser sent that number back as
  `Last-Event-ID`. The server could not read it.

## Decision

1. **A marker frame.** When a replay cannot be complete, it starts with `replay_truncated`. `sequence` is the last
   frame that is gone and `eventId` is `<threadId>:gap:<sequence>`. It carries no text; clients translate it.
2. **When.** A resume lost frames when the oldest buffered one is not the next one. A fresh replay lost frames when the
   list is at its cap and the run's `request_accepted` is no longer in it.
3. **Read from Redis, built at replay time.** Sequences are assigned and stored by one Lua script, so any replica gives
   the same answer. No new key, no change to publishing.
4. **A resume id wins over `replay=false`.** Only a connection that already dropped sends one.
5. **The reader decides whether it lost anything.** A marker at or below the highest sequence a connection has seen is
   ignored.
6. **Live text with a hole is not shown.** Chat and Compare drop it, say so, and wait for the stored answer; the labs
   add one timeline row. A new run or a search continuation shows live text again.
7. **A heartbeat is not a resume point.** The web client keeps the previous id.

## Consequences

- No new setting, table or environment variable.
- A client that does not know the type ignores it. The coding agent's single-model stream never asks for a replay; its
  Compare fallback does, skips the unknown type, and still shows only the lane text it received.
- While an answer with a gap is still being written, the user sees a sentence instead of text. Serving the whole
  partial answer would need it to be stored as it streams; a larger buffer only moves the limit.
- A buffer of exactly 100 frames from a source that never sends `request_accepted` is reported as truncated. The cost
  is one reload.
- Not covered: frames lost while a live connection stays up (a replica's Redis subscription dropping), and a
  `replay=false` connection that drops before receiving a single frame.
