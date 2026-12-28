# Change - Watchdog attack badges say whether the attack worked

## Files

- `docs/changes/2026-12-28-watchdog-attack-result.md` (A)
- `docs/13-adr/adr-278-watchdog-attack-outcome-and-grouping.md` (M)
- `docs/04-backend/watchdog-glossary.md` (M)
- `docs/11-runbooks/runbook-watchdog-served-attack.md` (M)

Documentation only. No code, no schema and no stored data changed.

## Before

An attack badge on the watchdog dashboard said `Served`. That word said the server answered with content, but it did not say
whether the attack worked. `Served` meant the same thing for a search box that answered a normal page and for a traversal that
returned a file. The operator had to open the event and read the outcome to find out.

## Now

Every watchdog attack badge starts with a result:

- **Attack succeeded**: a success kind (`attack-served`, `success-after-attack`, `probe-succeeded`,
  `credential-attack-succeeded`, `auth-failure-burst-then-success`, `account-sign-in-after-failures`, `secret-leaked`,
  `egress-after-attack`, `internal-path-leak`).
- **Attack failed**: no content was returned (refused at the edge, rate limited, refused, not found, redirected).
- **Cannot prove**: content was returned, the server answered with an error, or the answer is unknown.

The label `Served` is now `Answered with content`.

## Why

The owner asked for this on 2026-12-28 because `Served` did not say whether an attack worked.

## Limits

- The result is worked out in the frontend from the event kind and the stored outcome. Nothing new is stored, and the
  outcome rules in [ADR-278](../13-adr/adr-278-watchdog-attack-outcome-and-grouping.md) do not change.
- Request bodies are still not logged, so an attack in a POST body is still invisible.
- Backend emails and exports still use the old words (`Served` and the outcomes). Only the dashboard badge changed.

## Verification

Documentation review only: the three files above were read and updated in the same change.

## Stale when

The badge wording, the list of success kinds or the outcome rules change.
