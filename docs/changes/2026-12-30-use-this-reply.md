# 2026-12-30 - Use one reply of a comparison

- **Before:** after a Compare inside a chat, the next message was answered by a model that read every lane's answer, and
  exports and shares carried them all.
- **After:** with `chat.replyChoiceEnabled` on (seeded off), each finished lane has "Use this reply". The chat goes on
  with that reply only. The others stay readable, marked "Not used in this chat", and the pick can change until the next
  message.
- **Why:** the owner's rich-answers request (stage 7). Decision:
  [ADR-351](../13-adr/adr-351-a-comparison-in-a-chat-goes-on-with-the-reply-the-user-picks.md).
- **Not covered:** the coding agent, and the result grid of the standalone Compare page. A comparison started there can
  be picked from when its chat is opened.
