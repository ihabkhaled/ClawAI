# NPM Packages: Backend Services

The backend NestJS services share a common dependency set. This document catalogs every production dependency with its version, purpose, and usage location. Versions are the newest range any backend workspace declares (checked against the `package.json` files on 2026-12-30).

## Core Framework

| Package                    | Version | Purpose                                 | Used By      |
| -------------------------- | ------- | --------------------------------------- | ------------ |
| `@nestjs/common`           | ^12.7.6 | Core NestJS decorators, pipes, guards   | All services |
| `@nestjs/core`             | ^12.7.6 | NestJS application bootstrap            | All services |
| `@nestjs/platform-express` | ^12.7.6 | Express HTTP adapter for NestJS         | All services |
| `rxjs`                     | ^7.8.2  | Reactive extensions (NestJS internals)  | All services |
| `reflect-metadata`         | ^0.2.2  | Decorator metadata (required by NestJS) | All services |

## Authentication and Security

| Package             | Version | Purpose                                 | Used By                                                                      |
| ------------------- | ------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| `@nestjs/jwt`       | ^12.0.6 | JWT signing, verification, module       | auth, memory, file, audit, ollama, image, file-gen, client-logs, server-logs |
| `jsonwebtoken`      | ^9.0.3  | Low-level JWT operations                | All except health                                                            |
| `argon2`            | ^0.45.3 | Password hashing (Argon2id)             | auth                                                                         |
| `helmet`            | ^9.0.0  | HTTP security headers (HSTS, CSP, etc.) | All services                                                                 |
| `@nestjs/throttler` | ^6.8.0  | Rate limiting (100 req/min default)     | All services                                                                 |

## Database

| Package                       | Version | Purpose                                | Used By                         |
| ----------------------------- | ------- | -------------------------------------- | ------------------------------- |
| `@prisma/orm-postgres`        | ^8.0.1  | Prisma 8 client and config             | Every PostgreSQL service        |
| `@prisma/orm-framework`       | ^8.0.1  | Prisma 8 core                          | Every PostgreSQL service        |
| `@prisma/orm-family-sql`      | ^8.0.1  | Prisma 8 SQL layer                     | Every PostgreSQL service        |
| `@prisma/orm-target-postgres` | ^8.0.1  | PostgreSQL target                      | Every PostgreSQL service        |
| `@prisma/orm-toolchain`       | ^8.0.1  | `contract`, `migration`, `db` commands | Every PostgreSQL service        |
| `@prisma/cli-engine`          | 0.12.5  | `prisma.config.ts` helper              | Every PostgreSQL service        |
| `temporal-polyfill`           | ^1.0.8  | Date types the client needs            | Every PostgreSQL service        |
| `pg`                          | ^8.22.0 | PostgreSQL driver                      | Every PostgreSQL service        |
| `prisma`                      | ^8.0.1  | CLI, development dependency only       | Every PostgreSQL service        |
| `@nestjs/mongoose`            | ^12.0.3 | NestJS Mongoose integration module     | audit, client-logs, server-logs |
| `mongoose`                    | ^9.13.6 | MongoDB ODM                            | audit, client-logs, server-logs |

## Messaging and Caching

| Package   | Version | Purpose                               | Used By           |
| --------- | ------- | ------------------------------------- | ----------------- |
| `amqplib` | ^2.4.5  | RabbitMQ client (AMQP 0-9-1)          | All except health |
| `ioredis` | ^6.2.0  | Redis client (session cache, caching) | All except health |

## HTTP Client

| Package | Version | Purpose                             | Used By                         |
| ------- | ------- | ----------------------------------- | ------------------------------- |
| `axios` | ^1.23.0 | HTTP client for inter-service calls | health, ollama, image, file-gen |

## Logging

| Package       | Version | Purpose                             | Used By      |
| ------------- | ------- | ----------------------------------- | ------------ |
| `nestjs-pino` | ^5.3.2  | NestJS Pino logger integration      | All services |
| `pino`        | ^10.4.0 | High-performance JSON logger        | All services |
| `pino-http`   | ^11.0.0 | HTTP request/response logging       | All services |
| `pino-pretty` | ^13.2.0 | Human-readable log formatting (dev) | All services |

### Pino Configuration

All services configure pino with:

- Log level from `LOG_LEVEL` env var (default: `info`)
- Redaction of sensitive fields: `authorization`, `password`, `refreshToken`, `apiKey`, `token`, `secret`
- `pino-pretty` for development, JSON for production
- Auto-logging with SSE route exclusion

## Validation

| Package | Version | Purpose                                | Used By      |
| ------- | ------- | -------------------------------------- | ------------ |
| `zod`   | ^4.6.7  | Schema validation for DTOs and configs | All services |

### Zod Usage Pattern

```typescript
// Every DTO follows this pattern:
export const createUserSchema = z.object({
  email: z.string().email().max(255),
  username: z.string().min(3).max(50),
  password: z.string().min(8).max(128),
  role: z.nativeEnum(UserRole).optional(),
});
export type CreateUserDto = z.infer<typeof createUserSchema>;
```

## File Generation Libraries

| Package         | Version | Purpose                     | Used By  |
| --------------- | ------- | --------------------------- | -------- |
| `docx`          | ^9.21.0 | Microsoft Word DOCX builder | file-gen |
| `csv-stringify` | ^6.9.0  | CSV formatting              | file-gen |
| `markdown-it`   | ^15.2.1 | Markdown to HTML conversion | file-gen |

## Shared Workspace Packages

| Package                  | Purpose                                           |
| ------------------------ | ------------------------------------------------- |
| `@claw/shared-types`     | Enums, event patterns, type definitions           |
| `@claw/shared-constants` | Port numbers, service names, API prefix           |
| `@claw/shared-rabbitmq`  | RabbitMQModule, RabbitMQService, StructuredLogger |
| `@claw/shared-auth`      | AuthGuard, RolesGuard, decorators                 |

## Dev Dependencies (Shared Across All Services)

| Package                      | Version          | Purpose                                 |
| ---------------------------- | ---------------- | --------------------------------------- |
| `@nestjs/cli`                | ^12.1.0          | NestJS CLI (build, generate)            |
| `@nestjs/schematics`         | ^12.1.0          | NestJS code generators                  |
| `@nestjs/testing`            | ^12.7.6          | Testing utilities                       |
| `typescript`                 | 6.0.3            | TypeScript compiler                     |
| `vitest`                     | 5.1.2            | Test runner (ADR-099)                   |
| `unplugin-swc` + `@swc/core` | ^1.6.0 / ^1.16.2 | Decorator-metadata transform for Vitest |
| `oxlint`                     | 1.99.0           | Linter (the only linter, ADR-310)       |
| `oxlint-tsgolint`            | 7.1.2000         | Type-aware lint rules for Oxlint        |
| `prettier`                   | ^3.10.3          | Code formatter                          |
| `@types/node`                | ^26.6.12         | Node.js type definitions                |
| `@types/express`             | ^5.0.6           | Express type definitions                |
| `@types/amqplib`             | ^2.2.1           | AMQP type definitions                   |
| `@types/jsonwebtoken`        | ^9.0.10          | JWT type definitions                    |

ESLint packages exist only at the repo root as a rule library for the Oxlint plugins (ADR-310); no workspace lists one.
