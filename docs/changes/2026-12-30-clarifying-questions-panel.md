# 2026-12-30 - An answer can ask questions, answered from a panel

- **Before:** a model that needed a choice asked in prose and the user typed the reply.
- **After:** with `chat.questionsEnabled` on, a normal web chat answer may end with questions: listed in the transcript,
  and answerable in a panel above the composer (options with a recommended mark, several questions, typed own answer,
  one note). The answers go out as the next user message with structured metadata.
- **Why:** the owner's rich-answers request (web and server part of the questions stage).
- **Not covered:** voice answers in the panel (the composer microphone records an attachment and returns no transcript to
  the page, so a voice reply is a normal message); the coding agent; fan-out surfaces never ask.
- **Switch:** `chat.questionsEnabled`, seeded off. Off: prompts and behaviour are unchanged.
