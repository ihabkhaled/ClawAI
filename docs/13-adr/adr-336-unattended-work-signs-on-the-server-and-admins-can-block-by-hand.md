# ADR-336: Unattended work signs on the server, keys rotate, and an admin can block by hand

- Status: Accepted. Extends [ADR-332](adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md) and
  [ADR-282](adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md)
- Date: 2026-12-30

## Context

A pass could only be submitted by a signed-in admin, so deploys and nightly backups could not send one. A trusted key
was valid for ever. Blocking an address meant waiting for a detector or typing firewall commands on the host.

## Decision

1. **A second door for the server only.** `scripts/watchdog/announce-own-work.sh` signs with a key on the server and
   pipes the pass into `host-submit-cli.js` with `docker exec`. No network route is added. Only the `deploy` actor and
   the scopes `database`, `container`, `server` are accepted there, and the stored address is `::`, which matches no
   event. The same one-time store applies.
2. **It never affects its caller.** No key, no watchdog or a refusal means one line in the log and exit code 0.
3. **Trusted keys expire.** Each key has a `validUntil`; a pass must end before it, and the date may be at most 180
   days ahead. Several keys per actor allow rotation without a gap.
4. **Manual block.** `POST /api/admin/watchdog/response/blocks` takes one address and a reason. Every never-block rule
   and cap of ADR-282 applies, plus the caller's own address is refused. Only the pause after an unblock is skipped.
   It lasts 24 hours, touches no account and never calls the firewall from the container.

## Alternatives rejected

- **A long-lived admin token or service account on the server:** a far stronger secret than a labelling key.
- **A file the watchdog picks up:** needs a new mount in every compose file and a poller.
- **An HTTP route without an admin session:** reachable from every container on the network.
- **Blocking with `fail2ban-client` from a script:** skips every protection and leaves no record.

## Consequences

- The `deploy` private key lives on the server, readable by root and the deploy user. Someone who has either already
  controls docker and the watchdog, so the key gives them little. It only labels the four ordinary evidence kinds.
- The deploy and backup windows are 30 minutes each. Work that runs longer is alerted as usual; a pass is not ended
  early when the work finishes.
- During a deploy or backup window, a stopped container or a long query is labelled, not e-mailed, even if something
  else caused it. It stays on the dashboard with the actor's name.
- A forgotten key stops working on its date and the work is alerted again. That is the intended failure.
- A manual block shows the kind `manual-block` untranslated on the dashboard.
