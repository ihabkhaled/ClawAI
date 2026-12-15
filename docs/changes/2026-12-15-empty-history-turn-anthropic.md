# 2026-12-15 - an empty earlier turn no longer breaks Anthropic models

- **What broke:** on the owner's admin account every Claude pick (Sonnet, Fable, Haiku) failed with
  `PICKED_MODEL_FAILED` in a thread that held an earlier voice note sent with no text. Gemini worked.
  It was not credit, plan or an admin limit: Anthropic answered HTTP 400 `messages.2: user messages must
have non-empty content`.
- **Cause:** the voice-note turn is stored with empty content and was replayed as an empty user message.
- **Fix:** the history builder sends a one-line note for an empty earlier user turn and drops an empty
  earlier assistant turn (`context-assembly.manager.ts`, constant in `attachment-only-turn.constants.ts`).
- **Not changed:** the Highlight daily cap on unpaid calls (`HIGHLIGHT_CAPACITY`) is a separate finding, still open.
- **Proof:** `context-assembly-empty-history-turn.spec.ts`; vitest cannot run on this Windows host (Smart App
  Control), so the builder was also run through tsx and printed the two notes and no empty message.
