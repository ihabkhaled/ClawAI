# Chat: privacy, local models, plan limits and Stop

**What changes for users.**

- A local-only or privacy-first conversation stays local in Compare, Consensus, Escalation and every lab. Picking a
  cloud model there is refused: "This conversation is local-only. Pick only models that run on this server."
- Local models you pick by hand now work when they are installed on this server and your plan includes them. They
  were refused as not exposed.
- The automatic answer critic only uses a model your plan includes. If there is none, the review says no critic ran.
- Workspace AI actions now count toward your token limits and are refused when the limit is used up.
- Stop now ends Compare lanes and other waiting calls from every provider.
- Compare and Consensus run a search a model only promised, when research is on.
- Pasting a link to an internal or private address, in a message that would open it, counts as an abuse signal.
- Privacy-first with no local model shows its own message in chat and the labs. Editing an attached picture on a
  local-only or privacy-first message no longer switches to a cloud image editor.
- Client authors: `GET /api/v1/chat-messages/model-access/local` lists the local models and says whether
  privacy-first can be offered.

**For operators.** No new environment variable, migration or service. Deploy chat before or together with
live-service (platform-paid Highlight calls).
