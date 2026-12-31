# ADR-351: A comparison in a chat goes on with the reply the user picks

- Status: Accepted
- Date: 2026-12-30
- Asked by: the owner (rich answers, stage 7: two replies, pick the better)

## Context

An in-thread Compare stores one answer per model. All of them stayed in the history, so the next model read two to
five answers to one question, and an export or a share carried them all. The user had no way to say which one to keep.

## Decision

1. The comparison is the existing one: the user starts it and pays for every lane under the existing all-or-nothing
   hold. Picking calls no model and charges nothing.
2. `POST /chat-messages/thread/:threadId/reply-choice` with `{ messageId }` stores the choice in the lanes' metadata:
   `replyChoice` is `CHOSEN` on one and `NOT_CHOSEN` on the others. No migration.
3. Every read that feeds a model or leaves the chat drops the `NOT_CHOSEN` rows in the repository: recent history, the
   ascending read (shares, titles), the thread snapshot and cross-thread retrieval. The web's Markdown export drops
   them too.
4. The user's own transcript keeps every reply. `transcriptHidden` is not used, because the web removes those rows.
5. The pick can change until a later message exists. It takes the lock every send of the user takes, so a pick and a
   send cannot cross.
6. `chat.replyChoiceEnabled` (registry, default off) governs the button, the endpoint and the filter. Off, all replies
   are read again, also where one was picked.

## Consequences

- A thread of another user, a missing thread and a message of another thread all answer 404.
- While the switch is on, each history read makes one more query, scoped to the thread.
- A share made before the choice changes stays as published until the owner updates it.
- Search inside the chat still finds an unused reply. Cross-thread retrieval may still rank a thread by its words, but
  never reads it. Quoting one in a message sends the quoted text, because the user asked for it.

## Alternatives

- A new "two replies" send: a second path that spends, for what Compare already does.
- Deleting the other replies: the user paid for them and may want to change the pick.
- A column: needs a migration, and only comparison rows would use it.
