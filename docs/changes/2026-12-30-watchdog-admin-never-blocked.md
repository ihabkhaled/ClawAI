# Attack blocks never stop an administrator, and Unblock frees the accounts too

Date: 2026-12-30. Services: auth-service, security-watchdog, web app. Commit `c261ce2bb2`. Owner rule.

| Before                                                               | After                                                                         |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A blocked device was refused before the password, administrators too | It is checked after the password; an administrator is never refused           |
| A sign-in that sent no device passed the device check                | It is refused when a blocked device was used by that account or address       |
| Unblock lifted the address only                                      | Unblock first frees the accounts and devices, then the address, else it fails |

Why: a block meant for an attacker could lock out the person who has to lift it, and an unblock left people behind the
same address blocked for the rest of the week.

Decision: the 2026-12-30 update of
[ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md).
Proof: [QA record](../qa-evidence/2026-12-30-watchdog-admin-never-blocked.md).
