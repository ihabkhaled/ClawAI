# ADR-269: Agent credentials stay in agent-service and end with the account

- Status: Accepted (2026-12-03). Built, tested and proven on the local stack; not deployed.
- Amends: [ADR-144](adr-144-mobile-device-token-class.md) (closes its open item 3) and
  [ADR-265](adr-265-forced-password-change-is-enforced-by-every-service.md) (Redis writes around revocation).
- Rules: [rule 16](../../rules/16-authentication-and-authorization.md), [rule 69](../../rules/69-security-pass-on-every-change.md).
- QA: [agent-credentials-and-account-standing](../qa-evidence/2026-12-03-agent-credentials-and-account-standing.md).

## Context

An independent review proved on the local stack that:

1. A desktop device token was signed with the raw `JWT_SECRET`. Services that check only the signature accepted it
   as the full user, admin permission routes included.
2. A banned, suspended, deactivated or deleted account kept refreshing paired devices and kept using runner tokens
   and session keys. agent-service never asked who the account still was.

## Decision

1. **Desktop access tokens are signed with their own derived key**: HMAC of `JWT_SECRET` with context
   `claw:agent-device-access-token:v1`. Mobile tokens already had one (ADR-144). Only agent-service can read either.
   No client sends the paired device token anywhere else (coding-agent extension, `agent-cli`, desktop tray, QA
   scripts were read to prove it).
2. **auth-service is the authority on account standing.** `POST /api/v1/internal/users/blocked` (service token,
   1 to 200 ids, strict body) returns the ids that are banned now, not `ACTIVE`, or gone.
3. **agent-service asks it twice**: before a device refresh issues anything, and every 60 s for every account that
   still holds a device, session or runner credential.
4. **A blocked account loses everything**: devices and refresh tokens `REVOKED`, sessions `DISCONNECTED`, runner
   credentials revoked, in one transaction; `agent.device_revoked` per device. It is **permanent**: after an unban or
   reactivation the machine pairs or registers again.
5. **An unknown answer never revokes and never issues.** Device refresh answers 503 `refresh_unavailable` (the
   client retries; the refresh token is not spent). The sweep stops and tries again.
6. **Revocation in the database never waits on Redis.** Every revocation and marker write is bounded to 2 s, and
   callers close sessions in the database first. Self-deletion publishes the closed session ids. The deletion event
   uses a confirmed publish before the user id is erased.

## Consequences

- No migration, no new environment variable (agent-service reads the existing `AUTH_SERVICE_URL` and
  `INTER_SERVICE_AUTH_TOKEN`).
- Deploy auth-service before or with agent-service. Until auth has the route, device refresh answers 503.
- No re-pairing because of the key change: refresh tokens are untouched, so a paired device refreshes once.
- A desktop access token issued before the deploy stays readable by sibling services until it expires
  (`AGENT_ACCESS_TTL_SECONDS`, 15 minutes by default). agent-service refuses it at once.
- A temporary automatic suspension (1 hour, ADR-233) also unpairs the account's machines.
- A session key or runner token of a blocked account works for at most one sweep (60 s), longer while auth-service
  cannot answer.

## Not covered

Scheduled routines, recipes and routine or channel webhooks of a blocked account are not switched off by this change.
