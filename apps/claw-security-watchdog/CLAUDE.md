# Claw Security Watchdog — Development Rules

## Service overview

Watches the production host (server logs, network, nginx, containers, MCP, Postgres/Redis/Mongo,
TLS certs, known vulnerabilities), runs AI models to analyze and safely verify suspicious events,
and alerts an admin via dashboard + email. Full contract and env vars: [`README.md`](README.md).

**This is not a NestJS service** — unlike every other `apps/claw-*-service`, it has no DI
container. Each watcher is a plain module under `src/watchers/<domain>/index.ts` exporting a
`start()` function, dynamically imported by `src/main.ts` (`fs.readdir`, no hardcoded list). Keep
it that way: do not introduce `@nestjs/*` here, and do not add your watcher's name to `main.ts`.

## Ownership

- `src/shared/*` is the shared skeleton. Treat it as a stable contract: `event-bus.ts`,
  `mongo-client.ts` and `feature-flags.ts` export exactly what README.md documents. If your
  watcher needs something new from one of these files, add an export, don't change the shape of
  an existing one out from under every other watcher.
- `src/main.ts` is owned by the skeleton, not by any watcher. It needs no edit when a watcher is
  added or removed.
- `src/watchers/<your-domain>/` is yours alone once you create it. One subsystem agent per
  directory; never edit another watcher's directory.

## Baseline rules that still apply

This workspace is still a Claw backend service for everything that isn't Nest-specific:
[`docs/04-backend/backend-service-baseline.md`](../../docs/04-backend/backend-service-baseline.md)
— no `any`, no `console.log` (use `src/shared/logger.ts`), no `!` non-null assertion, no
`process.env` outside a dedicated config reader, every function has an explicit return type, no
default exports, every third-party library wrapped in its own utility file (`src/shared/logger.ts`
is that wrapper for `pino`; add one the same way for any new library).

## Safety defaults (do not change without an ADR)

- `WATCHDOG_AUTO_ACTION_ENABLED` (`src/shared/feature-flags.ts`) is hard-defaulted to `false`.
  Every watcher that can take a remediation action (stop a container, ban an IP, rotate a
  credential, …) MUST check this flag immediately before acting and treat anything other than the
  literal string `"true"` as off.
- This service has its own MongoDB, never shared with another service's database, never bound to
  a public port. See [ADR-274](../../docs/13-adr/adr-274-security-watchdog-service-exists.md).

## Commands

```bash
npm run dev
npm run build
npm run typecheck
npm run lint
npm test
```

## Per-workspace docs this file does not duplicate

Root [`CLAUDE.md`](../../CLAUDE.md) and [`AGENTS.md`](../../AGENTS.md) for monorepo-wide rules
(QA evidence, security pass, git/hooks, docs-move-with-code). This file adds only what is
specific to `claw-security-watchdog`.
