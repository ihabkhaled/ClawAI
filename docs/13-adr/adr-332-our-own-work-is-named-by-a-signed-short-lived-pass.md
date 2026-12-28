# ADR-332: Our own work is named by a signed, short-lived pass

- Status: Accepted. Refines [ADR-282](adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md)
- Date: 2026-12-29

## Context

The security watchdog cannot tell our own work (deploys, backups, server edits, tests) from an intruder doing the
same things. It emails about it and can block our own address. A fixed list of trusted addresses or a "quiet" switch
would also hide an intruder who uses our machine, account or network, and nobody would remember to switch it off.

## Decision

1. **A pass is signed with Ed25519** and names one actor (`owner`, `claude`, `clawai-agent`, `codex`, `deploy`), the
   scopes of work, a start, an end and a random nonce. Each actor has its own key, so one key never speaks for another.
2. **The private key stays on the signer's machine** (`~/.clawai/own-pass-<actor>.key`, written by
   `scripts/watchdog/own-pass.mjs`). The watchdog holds public keys only, in `src/own-pass/public-keys.ts`. That file
   is empty until a key is added, so every pass is refused by default.
3. **A pass lives at most 2 hours** (60 seconds of clock difference allowed) and cannot be renewed.
4. **It is submitted through an admin route**, `POST /api/v1/admin/watchdog/own-pass`, by a live admin session. The
   signature is checked before the payload is read, and a unique index on the nonce accepts each pass once. The
   sender's address is taken from the connection, never from the request body.
5. **A pass labels, it never hides.** A covered event alert keeps its severity, is stored and shown with the actor's
   name, and sends no message. The automatic blocker leaves an address alone only when every finding waiting on it is
   covered.
6. **Labelling is strict.** The event time must be inside the window, its domain must belong to a signed scope, and
   anything seen from an address must come from the address the pass was submitted from.
7. **Event kinds are an allowlist.** Only kinds deliberately listed as ordinary work can be labelled. A kind that
   describes harm or a successful attack is never listed, and a new or unknown kind alarms until someone adds it.
8. **Every doubt alarms.** An unreadable pass store, a bad date or an unknown domain means "not ours".

## Alternatives rejected

- **Trusted address list:** permanent, and it covers whoever sits on that address.
- **Muting or pausing the watchdog:** hides everything, including a real attack during the work.
- **A shared secret:** the server could forge passes, and one leak would cover every actor.

## Consequences

- Adding or removing a trusted key is a code change and a deploy.
- There is no button to cancel one accepted pass. It ends by itself within 2 hours; the runbook gives the manual way.
- While a pass is active, a thief with the same address who does listed, ordinary-looking work is not paged. The
  alerts are still on the dashboard with the actor's name, so read them after the work.
- A leaked private key is useless without an admin session, but must still be removed.
- The `auth` scope can be signed, but no event domain maps to it, so it labels nothing today.

How to use it: [runbook-watchdog-own-work-pass.md](../11-runbooks/runbook-watchdog-own-work-pass.md).
