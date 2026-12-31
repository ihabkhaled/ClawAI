# ADR-293: Deleting an account wipes every service and keeps only the money trail

- Status: Accepted (2026-12-12, owner decision: all of a deleted user's files and data are removed and wiped). Not deployed.
- Related: [ADR-266](adr-266-deleting-an-account-deletes-its-files.md) (files, the first consumer), [ADR-160](adr-160-threads-account-deletion-propagation.md) (Threads, partly superseded here), [ADR-269](adr-269-agent-credentials-stay-in-agent-service-and-end-with-the-account.md), [ADR-112](adr-112-revoked-sessions-stop-at-the-guard.md) (closed sessions), [event map](../../context/event-flow-map.md)

## Context

`DELETE /users/me` hard-deletes the account in auth-service: one transaction closes the sessions, deletes the user row (the
database cascades sessions, devices, plan assignments, notifications, tokens) and writes a `user.deleted` outbox row. Until
now only file-service, live-service, plugin-service, threads-service and thread-generation-service consumed the event. Chat,
memory, research, agent, workspace, image, file-generation, payment, audit, routing, connector and the two log services kept
everything, auth kept every ledger row under the old id, and threads-service kept public Threads anonymously. A deleted
person's chats, memories, prompts, images and billing profile were still on our disks.

## Decision

1. **One event, three deliveries.** The same `user.deleted` event (same `eventId`) is published at once (`round` 0), after one
   hour (`round` 1, once every access token and in-flight request is over) and after one day (`round` 2). `user_deletion_outbox_events.round`
   says which is next; the row keeps the user id until the last delivery, then forgets it. Every publish is confirmed. This is
   the durable retry: a consumer that failed past the broker's three retries, a service that was down, or a write that landed
   after the first pass is cleaned up by the next delivery. Auth also clears the user's quota counters in Redis before each one.
2. **Every consumer is idempotent and never skips a repeated `eventId`.** A consumer deletes by the event's user id only,
   in bounded batches with an iteration cap that throws (so the broker retries), and a second run deletes nothing and succeeds.
   One subscriber per service for the pattern (the broker dedupes by pattern).
3. **Wiped, not soft-deleted.** The consumers are: file (every file, archive entry, derived text, chunk session, published
   page), chat (threads, messages, attachments, receipts, delivery records, prompt library, public shares, Redis keys), memory
   (memories, context packs and items, embeddings, audit), research (runs, sources, claims, jobs, crawl runs), agent (devices,
   sessions, credentials, recipes, memory, owned listings, solely-owned organisations), workspace (revokes provider grants
   where an endpoint exists, then connectors, chains, runs, actions, objects, preferences, signatures, templates), plugin,
   live (history, streams, Highlight jobs, clips, uploads, YouTube account revoked at Google then deleted), threads (all of the
   person's Threads, public ones too, comments, reactions, reports' reporter), thread-generation, image (image, video, audio
   rows), file-generation, routing (decisions with the prompt text, by the new `routing_decisions.user_id`), audit (feedback
   tickets), client-logs (their logs).
4. **Kept, without the person.** Only what law, accounting or security needs, with the user id replaced by one placeholder per
   account and every name, address, e-mail, address-of-origin and free text removed:
   - **auth:** the credit wallet and its append-only ledger, settled weighted-usage records, unbilled-thinking cost rows
     (the platform's cost), session-administration audit rows, the banned-device marks of an abusive account (so a ban is not
     undone by deleting). Placeholder `deleted:<random uuid>`. Wiped: token ledger, feature counters, entitlement inbox, free
     allowance counters, plan-retirement bookkeeping, everything the cascade removes (incl. abuse signals and suspensions).
   - **payment:** invoices and lines, payment transactions, refunds, subscriptions and the billing-customer shell (amounts,
     tax, currency, dates, gateway transaction ids), user id `erased:<sha256 32 hex>`, refund reason `ACCOUNT_ERASED`, gateway
     customer and subscription references and billing e-mail nulled; live PayPal subscriptions are cancelled first. The
     immutable-invoice trigger accepts exactly that one edit, inside a transaction that sets `claw.account_erasure`. Deleted:
     checkout sessions, proration quotes, idempotency records, payment methods, invoice deliveries, outbox rows naming the user.
   - **live:** metering rows (usage charges, owed charges, Highlight usage charges, tombstones, rights attestations without
     address hash, locale or source hash) under `deleted:<random uuid>`; open owed charges are waived first so none vanishes.
   - **research:** cost entries and media-transcription cost rows (platform budget accounting), `deleted:<uuid>`.
   - **audit:** audit-log and usage-ledger rows keep action, severity and time; the actor or target id becomes
     `deleted-user-<sha256(eventId)[0..32]>`, and ip, e-mail, agent, names, free text and thread or message ids are removed.
   - **threads:** reports the person filed stay for moderation with no reporter; a comment other people answered stays as an
     empty `DELETED` placeholder so their replies keep their place.
   - **plugin / workspace / routing / connector / research settings:** admin-authorship columns (`created_by`, `updated_by`,
     `decided_by`) on shared configuration are nulled or given a placeholder; the configuration stays.
5. **Revoking outside our walls never blocks the wipe for good (a PayPal cancel is retried first):** Google (Gmail, Drive, Calendar, YouTube) and Slack
   tokens are revoked; PayPal subscriptions are cancelled (a failed cancel fails the payment event before the ledger is anonymised, so it is retried at once, +1h and +24h; only the +24h round goes on, with an error log).

## Consequences

- Auth holds the deleted user's id in the outbox for 24 hours (it is needed to publish rounds 1 and 2). It is erased with the
  last delivery. Nothing else holds the id afterwards except the SHA-256 blocks of file-service and the Threads services.
- A request still running when the account goes can write a row after the first pass; round 1 removes it. Rows written more than
  a day later cannot exist: the sessions are revoked and the user row is gone.
- A retried or redelivered event is cheap: a few empty queries per service.
- Gaps the owner knows about (stated, not hidden): Microsoft (SharePoint, OneDrive, Outlook) and most other workspace providers
  have no revocation endpoint, so only our copy of the token is deleted; plugin OAuth tokens are deleted, not revoked; a video
  already published to YouTube stays on YouTube; routing decisions written before 2026-12-12 carry no `user_id` and still hold
  prompt text until a retention sweep or thread ids from chat are added; public (signed-out) feedback tickets match by e-mail
  only and the event carries none; a shared agent organisation whose only OWNER was the deleted user keeps existing without an
  OWNER; a PayPal cancel that fails is logged as a count and not retried (the provider reference is already nulled).
- Rollback: an older auth image ignores `round` and publishes once; the column is harmless.

## Rejected

- A separate pending-deletion table in every service (file-service's pattern): ten more tables and sweepers for what three
  deliveries from one outbox already give.
- A sweeper that asks auth whether each user id still exists: it would also erase system and seed ids that are not in auth.
- Keeping ledger rows with the real id: a payment ledger needs numbers and dates, not the person.

## Addendum (2026-12-12): a deleted owner hands the agent organization to the next person

- **Decision (owner):** when the only OWNER of an agent organization is deleted, the longest-standing ADMIN becomes OWNER; with no
  admin, the longest-standing MEMBER; with nobody left, the organization and all its data are deleted. Longest-standing is the
  earliest membership `createdAt`, the membership id breaking a tie. This supersedes the Consequences line that a shared
  organization may keep existing without an OWNER (agent-service only; nothing else changed).
- **Why:** an organization with no OWNER cannot be managed by anyone (only an OWNER grants OWNER), and the members could not fix
  it. Deleting an account must still always wipe the person's data, so an organization with no other member goes too.
- **How:** one transaction per organization under a row lock; promotion and removal commit together, so no committed state
  lacks an OWNER; a repeated event finds no membership and does nothing. See the
  [service guide](../04-backend/service-guide-agent.md#organizations-when-a-member-is-deleted-ownership-is-handed-over-2026-12-12-adr-293-addendum).
- **Rollback:** revert the change; the previous behaviour (remove the membership, delete only organizations the user was alone
  in) returns. No migration to undo, and organizations already handed over keep their new OWNER.
- **Not done:** the promoted person is not notified (needs a shared-types notification kind and auth-service text).
