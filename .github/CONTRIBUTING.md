# Contributing to Claw

Thank you for your interest in contributing to Claw. This guide will help you get started.

---

## Getting Started

1. **Fork the repository** and clone your fork locally.

2. **Set up the development environment** by following the [Installation Guide](../docs/00-start-here/installation.md).

3. **Read the project rules** in [CLAUDE.md](../CLAUDE.md) -- these are the coding standards enforced across the project.

4. **Understand the architecture**: Claw uses a microservices architecture with <!-- count:services -->23<!-- /count --> backend services, <!-- count:sharedPackages -->10<!-- /count --> shared packages, and a Next.js frontend. See [ADR-004](../docs/adrs/004-microservices-architecture.md) for the architectural rationale.

---

## Project Layout

```
claw/
├── apps/
│   ├── claw-frontend/                # Next.js frontend (:3000)
│   ├── claw-auth-service/            # Auth (:4001)
│   ├── claw-chat-service/            # Chat (:4002)
│   ├── claw-connector-service/       # Connector (:4003)
│   ├── claw-routing-service/         # Routing (:4004)
│   ├── claw-memory-service/          # Memory (:4005, pgvector)
│   ├── claw-file-service/            # File (:4006)
│   ├── claw-audit-service/           # Audit (:4007, MongoDB)
│   ├── claw-ollama-service/          # Ollama (:4008)
│   ├── claw-health-service/          # Health aggregator (:4009)
│   ├── claw-client-logs-service/     # Client logs (:4010, MongoDB)
│   ├── claw-server-logs-service/     # Server logs (:4011, MongoDB)
│   ├── claw-image-service/           # Image generation (:4012)
│   ├── claw-file-generation-service/ # File export (:4013)
│   ├── claw-workspace-service/       # Workspace connectors (:4014)
│   ├── claw-agent-service/           # Desktop agent (:4015)
│   ├── claw-research-service/        # Research (:4016)
│   └── claw-llamacpp-service/        # Local frontier LLMs (:4017)
├── packages/
│   ├── shared-types/                 # @claw/shared-types
│   ├── shared-constants/             # @claw/shared-constants
│   ├── shared-rabbitmq/              # @claw/shared-rabbitmq
│   ├── shared-auth/                  # @claw/shared-auth
│   └── shared-utilities/             # @claw/shared-utilities
├── docker/                            # Split docker-compose.{dev,prod}.*.yml files
├── rules/                             # Authoritative engineering rules (read first)
├── skills/                            # Operational runbooks / toolkits
├── docs/                              # Full documentation
└── package.json
```

---

## Development Workflow

### 1. Pick or Create an Issue

- Check existing issues for something you want to work on
- If no issue exists for your change, create one first to discuss the approach
- Comment on the issue to signal that you are working on it

### 2. Create a Branch

Branch from `main` using a descriptive name:

```bash
git checkout -b feat/add-model-pinning
git checkout -b fix/refresh-token-rotation
git checkout -b docs/update-architecture
```

Branch naming conventions:

- `feat/` -- New features
- `fix/` -- Bug fixes
- `refactor/` -- Code refactoring (no behavior change)
- `docs/` -- Documentation changes
- `test/` -- Test additions or fixes
- `chore/` -- Build, CI, tooling changes

### 3. Start the Development Environment

```bash
# Install dependencies (all workspaces)
npm install

# Start the whole stack (infra + all services, auto-detects GPU).
# claw.sh is THE entrypoint -- never call `docker compose` directly
# (the legacy root compose file was removed; compose lives under docker/).
./scripts/claw.sh up

# Build every shared package locally, in dependency order (services also
# build them in-container on startup; the git hooks rebuild stale ones):
npm run affected:shared-build

# Follow one service's logs
./scripts/claw.sh logs chat-service

# Frontend dev server (run on the host, outside Docker)
npm run dev:frontend
```

Services compile with TypeScript 7 (the `typescript7` alias, run through
`tools/typescript/run-ts7.mjs`) + `tsc-alias`, not `nest build` -- see
[docs/08-runtime-devops/build-system.md](../docs/08-runtime-devops/build-system.md).

### 4. Make Your Changes

- Follow the code standards described below
- Write tests for new functionality
- Update every document your change makes stale, in the same commit, and add a
  `Docs:` trailer to the commit message (`Docs: updated <what>` or
  `Docs: none — <specific reason>`) — [rules/63](../rules/63-docs-move-with-code.md)

### 5. Verify Quality

Commit and push: the git hooks run the gates your change needs, scoped to what
it touches, and CI runs the rest. What runs where, by change type, is the gate
matrix in [rules/23](../rules/23-git-commits-hooks-and-release-gates.md#gate-matrix-by-change-type).
Never bypass a hook with `--no-verify`.

### 6. Submit a Pull Request

- Push your branch and open a PR against `main`
- Fill out the PR template with a clear description
- Link the related issue
- Ensure CI checks pass

---

## How to Add a New Microservice

If your contribution requires a new microservice:

### 1. Create the Service

```bash
mkdir -p apps/claw-<name>-service/src
```

Follow the structure of an existing service (e.g., `claw-auth-service`) as a template:

- `src/main.ts` -- NestJS bootstrap
- `src/app.module.ts` -- Root module with RabbitMQ, database, and shared-auth imports
- `src/<domain>/` -- Controllers, services, repositories
- `package.json` -- With workspace dependencies on shared packages
- `Dockerfile` -- Multi-stage build

### 2. Assign a Port

Add the port to `packages/shared-constants` and document it. Follow the existing port sequence (4001-4017).

### 3. Add Database (if needed)

If the service needs its own database:

- Add a new PostgreSQL (or MongoDB) service to `docker/docker-compose.dev.databases.yml` and `docker/docker-compose.prod.databases.yml`
- Assign the next available host port (PostgreSQL range 5440-5452)
- Add connection variables to `.env.example`

### 4. Register with Nginx

Add routing rules to `nginx.conf` so the frontend can reach the new service through the reverse proxy.

### 5. Register with Health Service

Update the Health service to include the new service in its health aggregation.

### 6. Add RabbitMQ Events

If the service publishes or consumes events:

- Define event types in `@claw/shared-types`
- Define routing keys in `@claw/shared-constants`
- Use `@claw/shared-rabbitmq` for publishing and consuming

### 7. Update Docker Compose

Add the service container to `docker/docker-compose.dev.services.yml` and `docker/docker-compose.prod.services.yml` with proper dependencies, health checks, and network configuration. If the service needs GPU passthrough, also add it to the matching `docker/docker-compose.{dev,prod}.gpu-{nvidia,rocm,vulkan}.yml` overlays.

### 8. Update Documentation

Update `README.md`, `docs/00-start-here/installation.md`, `docs/06-data/environment-variables.md`, and any other affected docs.

---

## Shared Packages Workflow

The <!-- count:sharedPackages -->10<!-- /count --> shared packages under `packages/` are consumed by all microservices:

| Package                  | Purpose                                               |
| ------------------------ | ----------------------------------------------------- |
| `@claw/shared-types`     | Enums, TypeScript types, event contracts              |
| `@claw/shared-constants` | Service ports, names, exchange config                 |
| `@claw/shared-rabbitmq`  | NestJS RabbitMQ module wrapper                        |
| `@claw/shared-auth`      | JWT guard and role decorators                         |
| `@claw/shared-utilities` | jwt, http-client, crypto, retry, safe-stringify, etc. |

Each shared package has its own `lint` / `test` / `build` / `typecheck`
scripts and is a first-class CI matrix entry. They build with TypeScript 7
(`npm run build -w packages/<name>`).

### Making Changes to Shared Packages

1. Make your change in the relevant `packages/<name>/` directory.
2. Rebuild the package: `npm run build -w packages/<name>`.
3. All consuming services will pick up the change (npm workspaces symlinks).
4. Test the change in at least one consuming service.
5. If adding a new export, verify all consuming services compile with `npm run typecheck`.

### Adding a New Shared Package

1. Create `packages/<name>/` with `package.json`, `tsconfig.json`, and `src/`.
2. Set the package name to `@claw/<name>` in `package.json`.
3. Add the package to the root `package.json` workspaces array.
4. Run `npm install` from the root to link the new package.
5. Add the package as a dependency in consuming services' `package.json`.
6. CI needs no edit: the setup job builds every shared package in dependency
   order and the matrices are derived from the workspace list. Do add the
   package to every consumer's `Dockerfile` and `Dockerfile.dev`
   ([rules/14](../rules/14-shared-packages.md) §6).

---

## Docker Workflow

`scripts/claw.sh` is the **only** supported entrypoint. It stitches the split
compose files under `docker/` and auto-applies the right GPU overlay
(NVIDIA / ROCm / Vulkan). Never invoke `docker compose -f …` directly.

### Starting / stopping everything

```bash
./scripts/claw.sh up        # dev (default), all services + auto-GPU
./scripts/claw.sh --prod up # production
./scripts/claw.sh down      # stop all
./scripts/claw.sh status    # health of all groups
```

### Rebuilding after code / dependency changes

```bash
./scripts/claw.sh services:rebuild   # full stop -> rm -> rmi -> build cycle
```

For a quick code-only refresh, services hot-reload via `node --watch` on
`dist/` (TypeScript 7 + tsc-alias watchers). Only rebuild when dependencies or the
Prisma schema change. `apps/<service>/deprecated-prisma7-migrations/` is reference only: never run, edit or add to it
([ADR-360](../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md)).

### Viewing logs

```bash
./scripts/claw.sh logs chat-service   # follow one service
```

---

## Code Standards

The full code standards are documented in [CLAUDE.md](../CLAUDE.md). Key rules:

### TypeScript

- Never use `any` -- use proper types or `unknown`
- Never disable lint rules (no `eslint-disable`) -- fix the underlying issue
- Use `type` over `interface` unless declaration merging is needed
- All functions must have explicit return types
- Use enums for domain constants, never string literal unions

### Backend (NestJS Microservices)

- Follow the layered architecture: Controller -> Service -> Manager -> Repository
- Validate all input with Zod DTOs
- Use guards from `@claw/shared-auth` for authentication and authorization
- Log with pino structured logger, never `console.log`
- Never log secrets, tokens, or API keys
- Publish domain events to RabbitMQ, never call another service's database directly

### Frontend (Next.js)

- Follow the layered architecture: View -> Controller (Hook) -> Service -> Repository
- Use TanStack Query for server state, Zustand for client state
- Use React Hook Form with Zod for form handling
- Components delegate logic to hooks, never call services directly

### General

- Keep functions focused and short
- Extract utilities aggressively
- Prefer predictable code over clever code
- Never build god-files -- keep modules focused

---

## Pull Request Process

### PR Requirements

1. **Description**: Clear explanation of what the PR does and why
2. **Issue link**: Reference the related issue (e.g., "Closes #42")
3. **Tests**: New or updated tests for the change
4. **Documentation**: Updated if the change affects APIs, config, or architecture
5. **Quality gate**: All CI checks pass (lint, typecheck, build, test)
6. **Single concern**: Each PR addresses one logical change

### Review Process

- At least one maintainer review is required before merging
- Reviewers will check code quality, test coverage, and architectural fit
- Address review feedback by pushing new commits (do not force-push during review)
- Once approved, the PR will be squash-merged into `main`

### What Makes a Good PR

- Small and focused (under 400 lines of changed code when possible)
- Clear commit messages that explain the reasoning
- Tests that cover both happy path and error cases
- No unrelated changes mixed in

---

## Testing Requirements

All contributions must include appropriate tests:

| Change Type           | Required Tests                                       |
| --------------------- | ---------------------------------------------------- |
| New microservice      | Unit tests for service, integration test for API     |
| New frontend page     | Component test, update E2E if it is a critical path  |
| Bug fix               | Regression test that fails without the fix           |
| Utility function      | Unit tests covering edge cases                       |
| Shared package change | Unit tests in the package, verify consuming services |
| Refactor              | Existing tests must continue to pass                 |

See [Testing Overview](../docs/09-testing/testing-overview.md) for detailed testing guidance.

---

## Commit Conventions

Claw follows conventional commit format:

```
<type>(<scope>): <description>

[optional body]

[optional footer]
```

### Types

| Type       | Purpose                                  |
| ---------- | ---------------------------------------- |
| `feat`     | New feature                              |
| `fix`      | Bug fix                                  |
| `docs`     | Documentation changes                    |
| `refactor` | Code change that neither fixes nor adds  |
| `test`     | Adding or updating tests                 |
| `chore`    | Build, CI, tooling, dependencies         |
| `style`    | Formatting, whitespace (no logic change) |
| `perf`     | Performance improvement                  |

### Scopes

| Scope        | Area                   |
| ------------ | ---------------------- |
| `frontend`   | Frontend application   |
| `auth`       | Auth service           |
| `chat`       | Chat service           |
| `connectors` | Connector service      |
| `routing`    | Routing service        |
| `memory`     | Memory service         |
| `file`       | File service           |
| `audit`      | Audit service          |
| `ollama`     | Ollama service         |
| `health`     | Health service         |
| `shared`     | Shared packages        |
| `infra`      | Docker, CI, deployment |
| `docs`       | Documentation          |

### Examples

```
feat(memory): add context pack CRUD operations
fix(auth): prevent refresh token reuse after rotation
docs(routing): update API endpoint documentation
refactor(chat): extract message streaming into dedicated service
test(connectors): add integration tests for secret encryption
chore(infra): add MongoDB container for audit service
feat(shared): add audit event types to shared-types
```

---

## Questions?

If you have questions about contributing, open a discussion on the repository or reach out to the maintainers.
