# @claw/shared-auth

The shared NestJS guards. See [AGENTS.md](AGENTS.md) for the generated workspace map.

## Forced password change (ADR-265, 2026-12-03)

`SessionRevocationGuard` also refuses a token carrying `mustChangePassword` (403 `PASSWORD_CHANGE_REQUIRED`) unless the
route has `@AllowDuringPasswordChange()`. It reads the header or `?token=`, as `AuthGuard` does. A guard that admits a
credential without that claim calls `assertNoPendingPasswordChange(userId)`; an exception filter keeps the code with
`pickPasswordChangeRefusalCode`.

## The client claim (ADR-238, 2026-11-30)

`AuthGuard` copies the signed `clientSurface` claim onto the principal through `resolveClientSurface`: a missing or
unknown value is `UNKNOWN`. It describes which app is calling for reporting only. No guard, permission, limit or price
may read it.

## Cross-replica throttling (2026-12-05)

`createRedisThrottlerStorage` (`src/throttle/`) is a `ThrottlerStorage` that keeps every counter in Redis, so a limit holds across
all replicas of a service (chat-service runs four; an in-memory counter let a caller send four times the limit). A Redis
error fails open (the call is let through): it is an availability guard, not a money or auth gate.
