# ADR-324: A normal message can ask to connect a platform, and then use it

- Status: Accepted (owner order, 2026-12-23). Built by workers K1 to K5 in one slice; nothing here is proven until its QA record
  ([2026-12-23-platform-connections-in-every-chat](../qa-evidence/2026-12-23-platform-connections-in-every-chat.md)) has passing lanes.
- Date: 2026-12-23

## Context

Plugins and MCP servers already work in ClawAI, but only for a message that @mentions them
([ADR-171](adr-171-plugins-are-a-separate-service-with-a-curated-catalog.md),
[ADR-179](adr-179-user-mcp-servers-are-ssrf-guarded-and-consent-gated.md),
[ADR-184](adr-184-own-mcp-servers-reach-chat-through-the-pinned-snapshot.md),
[ADR-185](adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md),
[ADR-187](adr-187-admin-curates-the-catalog-and-decides-user-servers-from-the-database.md)). The owner wants what ChatGPT, Claude
and Gemini do: the user writes a normal message ("open an issue for this bug in my repo", "what is on my calendar tomorrow"), the
product sees that a platform is needed, asks to connect it when it is not connected, asks before it reads or changes anything, and
then does it. In every chat mode, not only the single-model chat.

Four things stood in the way: sign-in worked only for public (PKCE) clients with addresses typed by hand, the catalogue held a few
platforms, the chat offered tools only for an @ mention, and nothing could pause a turn to connect an account.

## Decision

The contract is `K-CONTRACT.md` of the 2026-12-23 batch; these are the decisions that must stay true.

1. **Relevance is decided by a model step, never a keyword list alone.** The existing semantic intent answer, or one small structured
   decision through the existing model chokepoint, names at most three connected platforms whose tools to offer (a setting) and at
   most one platform the user needs but has not connected. Nothing relevant means the turn is exactly as before, with no extra call
   for a message that plainly needs no platform. An @ mention still works and wins.
2. **A missing platform pauses the turn on a connect card.** One open request per user, platform and conversation, stored in
   plugin-service, ten minutes (a setting). Connect opens the provider's sign-in in a new tab from the click itself; when it
   finishes, the same turn goes on with the tools. Not now, declined, expired or failed: the model answers without the tool and says
   so plainly. The wait holds no credit and survives a reload.
3. **The first read on a connected account asks too**, because it opens private data (`consent.askBeforeRead`, default on). Public
   plugins with no account never ask for a read. A change asks until granted; a delete always asks. After untrusted content is in the
   turn, every non-read call asks again even with "always". These two rules already existed and are kept.
4. **One identical question is one card for a whole fan-out run**, and a write runs once per run, never once per lane. Repair,
   Verify, the judge and the critic get no tools. Local-only threads get no tool, no card and no message text sent out. Coding-agent
   Runtime V2 threads are not touched.
5. **The app secret is typed by an admin once**, sealed with the existing credential crypto, and never returned, logged, audited or
   put in a manifest, example or doc. A platform whose app is not set up shows "needs admin setup" to an admin and is not suggested
   to a user. Authorize and token addresses come from the curated entry or from vetted discovery, never from the browser.
6. **All outbound traffic goes through `SafeEgressManager`.** Every number is an admin setting (rule 76); the master switch is
   `connections.autoSuggest`.
7. **The proof kit never opens the guard.** The fake MCP server and the fake OAuth provider live in test code
   (`apps/claw-plugin-service/src/modules/__tests__/proof-kit`). They sit behind the egress manager's own constructor seam (the
   resolver and the transport), so the production guard that refuses private addresses runs in every test, and a test can prove it
   still refuses. No environment variable, header or flag in production code can switch it off.

## Options not taken

- **A keyword list** ("github", "calendar", "issue") to pick platforms: wrong in most languages and on every vague message.
- **Offer every connected platform's tools on every message:** pays for their tool lists on every turn and widens what a poisoned
  result could reach.
- **One approval per lane** in Compare and Consensus: asks the same question three times and can write three times.
- **Silent first read:** a read of a mailbox or a repository is the exposure; asking once is the price.
- **Let the browser carry the authorize address:** it would turn the sign-in start into an open redirect.
- **A production switch for local proof** (to let the egress guard reach a fake on 127.0.0.1): rejected outright; see decision 7.

## Consequences

- A relevance step can cost one small model call on a message that mentions something platform-shaped; the settings cap it.
- Users see more cards. The connections page lets them set Ask, Always or Never per tool, with "all reads" and "all changes".
- Honest limits: a vendor with no hosted MCP server that accepts an ordinary app is not in the catalogue, and the docs say so; a
  platform is "connected" on the marketing page only when it passed the local proof stack.
- The kit's in-memory consent store is a twin of the Prisma repositories. The real repositories keep their own specs; a change
  to either side must change both.
- Tests that need code from the other workers are written as visible `todo` entries (confidential clients, discovery, connect
  requests, `askBeforeRead`, per-tool NEVER) and become real the day that code lands.

## Amendment (2026-12-23, review fixes)

- A tool set to Ask wins over a class set to Always; withdrawing or changing a tool removes its Always rows and chat grants, never a Never.
- Tools have a local name (`[a-z0-9_]{1,40}`) that is stored and offered; the vendor's name goes on the wire. Two vendor names with one local name keep the first.
- A tool-level Always lapses if the tool's risk rises (`granted_risk`).
- A public read that reaches the web with free text asks in a tainted turn.
- READ tools are curated only from a vendor page that lists them; otherwise WRITE.

## Where it lives

[Service guide: plugin](../04-backend/service-guide-plugin.md) · [feature page](../02-business-product/platform-connections.md) ·
[runbook: set up a platform app](../11-runbooks/runbook-platform-app-setup.md) ·
[skill: connect a platform](../../skills/connect-a-platform-in-chat.md) · [parity map](../../context/chat-surface-parity-map.md) ·
[QA record](../qa-evidence/2026-12-23-platform-connections-in-every-chat.md).

## Amendment (2026-12-23, review fixes, worker KA)

- A change is made once per user request: chat-service sends one `runId`, plugin-service keeps a run ledger and every
  other lane, fallback, tier or redelivery gets the first call's stored outcome (no new write, no new card). Unknown
  outcomes are never repeated. Rows hold no arguments and expire by the `runLedger.*` settings.
- Only a client that sent `platformCards: true` may wait on a card; an edited or regenerated turn keeps the flag of its
  original message.
- A turn that starts with outside text starts tainted; the number of answers waiting on cards is limited per user and per
  server by registry settings; Stop ends a card wait and a late yes runs nothing.

## Amendment (2026-12-23, K1: third security look and live-run leftovers)

- **Deleting asks every time, in code too.** No stored grant of any kind skips the card for a DESTRUCTIVE tool: the gate ignores
  `extraGrant` for it, the card offers neither "this chat" nor "always" (`alwaysNeedsConfirmation` stays on the wire, always
  false), `ALWAYS` on a DESTRUCTIVE tool is refused on the card and on the connections screen, and an older "confirmed" row is
  ignored. This replaces the "confirmed twice" rule of ADR-185 for platforms and installs.
- **A text-taking READ is judged by what it could take.** A schema shape the outbound-text check does not fully understand counts as free text.
- **Outside text is remembered.** Deep research reports and summaries and answers to turns with files leave the taint marker.
- **One run per request.** `message.routed` carries the request's own stamp (`requestedAt`), so a redelivered `message.created`
  keeps its run id; Regenerate and edit remain new runs. A change answered by an unclassified 5xx is "result not known".
- **A tool's own timeout only.** A published tool follows `call.timeoutMs` unless its manifest really set a timeout.
- **A failed sign-in is not "Not now".** Only `access_denied` closes the connect request as DECLINED; a technical failure closes
  it as EXPIRED and the platform can be offered again. Publish-ready tries the least recently tried platform first.
