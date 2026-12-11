# ADR-289: What a model says before a tool call is its own bubble

**Status**: Accepted
**Date**: 2026-12-11

## Context

A model often writes a sentence ("Let me open that page.") in the same turn as a tool call. The three tool loops
(`@`plugin, media, Ollama web tools) kept only the final turn's text, so those words were paid for and thrown away.
While a tool ran for minutes, the user saw a spinner.

## Decision

1. **Metadata, not rows.** The answer stays one `ChatMessage`. The earlier turns' text is
   `metadata.answerSegments: string[]`, in order. `content` is still the final answer only, so copy, quote,
   read-aloud, export, memory and the judge are unchanged. No migration.
2. **Only tool turns.** Text is kept when the same turn asks for a tool and the loop goes on to run it. The judge,
   the critic and the coding agent's Runtime V2 loop (it has its own journal) are not covered.
3. **One helper.** Every loop calls `keepAnswerSegment`: reasoning is removed (rule 56), blank text is ignored, at
   most 10 segments of 8,000 characters. The media loop first strips a claim of media that does not exist yet.
4. **One live frame.** `assistant_segment` `{ segment: { index, text } }`, never terminal, sent after that turn's
   reply is complete. Only a chat answer sends it: Compare lanes and lab steps share their thread's stream, so
   their bubbles arrive with the stored message.
5. **No new spend.** One hold and one usage record per model call, exactly as before.

## Consequences

- No new setting, table or environment variable. Zero data retention drops the key (its metadata is an allowlist),
  and `message.completed` carries `content` only.
- A client that does not know the frame or the key shows the final answer, as before.
- A capped Ollama tool loop whose wrap-up call fails answers with the last turn's words; that segment is removed so
  the words are not shown twice.
- Consensus, Escalation and the labs show only the segments of their final media step.
- A new tool loop must call `keepAnswerSegment`, or its interim text is lost again.
