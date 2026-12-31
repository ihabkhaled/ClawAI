# ADR-337: A coding agent's answer is previewed while it is written; the answer itself does not change

**Status:** Accepted, 2026-12-30. Built and switched off (`chat.agentPreviewEnabled`, default off).

## Context

A coding-agent run showed nothing while the model wrote, then the whole answer at once. Agent calls are buffered,
the run journal keeps only 1000 events, and text the server has published cannot be taken back with `model.delta`
(repair turns, drift correction, a tool request written as text, the 64 KiB cut all change it afterwards). The owner
approved a temporary preview on 2026-12-30: billing unchanged except that a Stop charges the words already shown,
hidden once a tool call starts, off until a security review passes.

## Decision

Read the provider as a stream, settle exactly as before, and show the text as a throwaway preview.

- The transport rebuilds the provider's own reply body from the stream and hands it to the **same parser** as a
  buffered reply. A stream that ends before the provider said it finished is a failure, never a short answer. A
  provider that ignores `stream: true` is read as plain JSON; one that refuses to stream a model is sent buffered.
- Lanes: OpenAI Chat Completions and Responses (OpenAI, DeepSeek, xAI, Gemini's compatible surface), Anthropic
  Messages, llama.cpp. Aggregators, native Gemini and both Ollama lanes stay buffered.
- A new journal event `model.preview` `{turnId, text, hidden?}`, coalesced
  (`chat.agentPreviewFlushMs`) and counted per run inside Redis (`chat.agentPreviewMaxEventsPerRun`).
- `model.delta` is unchanged and stays the only answer. Clients drop the preview at `model.delta`, `tool.requested`,
  the end of the run and Stop.
- Only answer text is previewed, only when tools travel natively or there are none, and the preview stops at the
  first sign of a tool request or inline reasoning.

## Rejected

- **The web chat streaming lane** (`streamCandidate`). It loses the settled cost in the panel, the awaited quota
  record, the charge id behind file refunds, Stop by run, and it sends agent text to the web thread's stream.
- **Streaming `model.delta` itself.** Text once shown could not be withdrawn.

## Consequences

- Old extensions ignore the unknown event type.
- A Stop bills the prompt estimate, and since the owner's decision of 2026-12-30 also the estimated tokens of the
  words the preview had already shown (what the journal accepted, a withdrawn preview included). Without a preview
  the output is 0, as before.
- Only the run's owner can read a preview: the events are in the run journal, behind the thread ownership check of
  the stream and the owner-bound run binding.
- Usage equality between stream and buffered replies is tested on recorded shapes, not yet on live providers.
- Stale when: the journal cap, the client's handling of unknown event types, or the buffered chokepoint changes.

Details: [chat service guide](../04-backend/service-guide-chat.md),
[runtime progress](../03-architecture/runtime-progress.md).

A streamed Anthropic reply cut inside a tool's input (`max_tokens`) keeps its stop reason and usage with an empty input,
as the buffered API would, so the call is still settled.
