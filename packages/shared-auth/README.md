# @claw/shared-auth

The shared NestJS guards. See [AGENTS.md](AGENTS.md) for the generated workspace map.

## The client claim (ADR-238, 2026-11-30)

`AuthGuard` copies the signed `clientSurface` claim onto the principal through `resolveClientSurface`: a missing or
unknown value is `UNKNOWN`. It describes which app is calling for reporting only. No guard, permission, limit or price
may read it.
