# ADR-318: One file turn in chat plans all file work

- Status: Accepted
- Date: 2026-12-22

## Context

A request such as "make it pdf", "zip these" or "حوله لصورة" was handled by separate steps: archives (ADR-312), links and
attachments (ADR-315), and the file writer. Each had its own planner call and its own idea of what "it" means. The labs
ran none of them. The owner asked for short, vague requests to be understood in any language, with a question only when
the readings really differ.

## Decision

- **Routing reads the file request; chat acts on it.** The turn-intent classifier that already runs on every turn also
  returns `turnIntent.file`: the action, the sources, the formats and the operations. There is no extra model call
  ([rule 67](../../rules/67-turn-intent-is-semantic-keywords-are-only-the-fallback.md)). It sees a **manifest** of what the chat
  holds: names and types under short handles (`ATT1`, `LINK1`, `FILE1`), never an id, a full link or any content.
- **One manager decides, on every surface.** `FileTurnManager` answers with one of three outcomes: nothing to do, a
  finished reply, or work for the writer model. Compare, Consensus, Escalation and the labs reach it through
  `SurfaceFileTurnManager` ([rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md)): it only looks whether the send
  is file work, queues it as a chat turn and answers at once, so no file is made inside an HTTP request and a restart
  ends with the file or an honest answer.
- **Which file, when none is named**: attached now, then the newest file, then the newest link, then the last answer.
- **The capability matrix picks the lane, not the model.** `FILE_CAPABILITY_MATRIX` in `@claw/shared-types` says which
  service can make which format from which source. A pair that is not in it is refused by name, with up to six formats
  that do work. A format is never swapped in silence.
- **A model never invents bytes.** It plans edits and writes text. A program makes the file.
- **One short question.** Chat asks when the source, the format or a password is missing, and the next message answers
  it. The same question is never asked twice.
- **Passwords are masked in chat.** They are taken out of the message before any model reads it, sent beside the
  operation, and never stored.
- **The reply is written from the result.** Success is claimed only for a file that exists.
- **With no model, a small fallback** acts only on short, plain requests and leaves the rest to the normal answer.

## Lanes

| Lane      | When                                                     | Who makes the file      | Counted as        |
| --------- | -------------------------------------------------------- | ----------------------- | ----------------- |
| TRANSFORM | An engine can make it from the source                    | file-service and worker | `FILE_TRANSFORM`  |
| DELIVER   | A link or file given back, or its text laid out          | file-service (ADR-315)  | see ADR-315       |
| RENDER    | Text that exists, laid out as a document or a slide      | file-generation-service | `FILE_TRANSFORM`  |
| WRITE     | New words are needed: a report, a translation, a project | file-generation-service | `FILE_GENERATION` |
| SAME      | The file already has the asked format                    | nobody                  | nothing           |

A lane is taken only when it carries out every asked operation on every source. Otherwise the steps are chained under one
allowance slot (for example WRITE, then the worker puts the password on), and what no chain can do is refused by name.

## Consequences

- The steps of [ADR-312](adr-312-archives-are-opened-and-re-packed-by-the-server-never-by-a-model.md) and
  [ADR-315](adr-315-a-linked-or-attached-file-is-handed-back-from-its-real-bytes.md) are now lanes of this turn. They
  still run by themselves when routing sends no file intent, so an older routing-service keeps working.
- **The Repair lab, the judge and critic passes and the lanes of a Deep research run do not run it.**
- An edit of an Office file costs one small model call for the plan. A conversion costs none.
- New formats are added to the matrix and an engine, not to a prompt or a word list.
- How well a live model reads such requests in each language is not measured yet. Unit tests cannot show it.
- Flow and trust boundaries: [file-studio-architecture](../03-architecture/file-studio-architecture.md).
