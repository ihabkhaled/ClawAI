# ADR-349: One answer body for every chat surface

- Status: Accepted
- Date: 2026-12-30
- Asked by: the owner (rich answers in every chat module, one shared code)

## Context

The server side of chat is one pipeline (ADR-155) but the drawing of an answer was not. Eight lab cards drew plain
text, so a table showed as raw pipes. Compare had its own card with no citations and no delivered files. The live answer
was plain text until it finished.

## Decision

1. The web draws an answer through `AnswerBody` (delivered files, text, media, sources, read from the stored message
   metadata) and model text through `AnswerText`. No chat component imports the markdown renderer.
2. `readAnswerBodyView` is the only reader of those metadata keys for drawing. A later ordered-block contract replaces
   its body, not its callers.
3. The live answer is markdown in parts: a finished block is parsed once, only the block being written is read again.
   A block is never cut inside a code fence, a kept HTML block, a list or an indented continuation. An unfinished block
   over 20,000 characters shows as plain text until it ends (a parser budget, not a setting).
4. `answer-renderer-parity.test.ts` reads the sources and fails when a surface draws answer text itself.
5. Public share pages and Thread articles keep their own renderers (no raw HTML, no remote images).

## Amendment 2026-12-31: outside pictures

The signed-in renderer had allowed any `http`/`https` picture. It now loads and links only our own files; anything
else is a note. The content security policy already blocked most such requests, but left an empty box and a Download
link to the outside address.

## Consequences

- Lab cards show tables, code, citation links and media. A single line break in a lab answer now follows markdown.
- A link whose definition sits in another block resolves only when the answer is finished.
- A surface shows citation links only for what the server stored on its message
  ([ADR-348](adr-348-every-surface-stores-its-numbered-sources.md) stores them on every surface).
- No server, database, setting or translation key changes.

## Alternatives

- Re-parse the whole live answer on every delta: the cost grows with the answer and long tables freeze the tab.
- Keep plain text while streaming: the reader sees pipes and hashes until the end.
