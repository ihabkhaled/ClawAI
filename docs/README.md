# ClawAI Documentation Hub

> **Every AI, one workspace.** Every frontier AI model in one workspace that sees, hears, researches and builds — pay as you go, bring your team, or run it on your own hardware. Positioning: [Product Vision](01-executive-context/product-vision.md) · flagships: [Flagship Features](02-business-product/flagship-features.md).
>
> Architecture: a local-first AI orchestration platform -- 20 NestJS backend services + Next.js frontend + 14 PostgreSQL + MongoDB + Redis + RabbitMQ + Ollama + ClamAV

---

## Quick Start by Role

| Role              | Start Here                                                    | Then Read                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **New Engineer**  | [Onboarding (5 min)](00-start-here/onboarding-5-minutes.md)   | [System at a Glance](00-start-here/system-at-a-glance.md) -> [Backend Services](04-backend/services-index.md)                                                                           |
| **Product Owner** | [Product Vision](01-executive-context/product-vision.md)      | [Flagship Features](02-business-product/flagship-features.md) -> [Feature Inventory](02-business-product/feature-inventory.md) -> [User Journeys](02-business-product/user-journeys.md) |
| **QA / Tester**   | [Testing Strategy](09-testing/testing-strategy.md)            | [UAT Guide](10-uat-acceptance/uat-guide.md) -> [API Reference](12-reference/api-reference.md)                                                                                           |
| **DevOps**        | [Docker Guide](08-runtime-devops/docker-guide.md)             | [Nginx Reference](08-runtime-devops/nginx-reference.md) -> [Troubleshooting](11-runbooks/troubleshooting.md)                                                                            |
| **AI Agent**      | [AI Context Pack](15-ai-context/ai-context-pack.md)           | [Codebase Navigation](15-ai-context/codebase-navigation.md) -> [Services Index](04-backend/services-index.md)                                                                           |
| **Architect**     | [System Architecture](03-architecture/system-architecture.md) | [Message Flow](03-architecture/message-flow.md) -> [ADRs](13-adr/adr-index.md)                                                                                                          |

---

## Documentation Map

### Layer A: Fast Context (30 seconds to 5 minutes)

| Document                                                         | Purpose                                |
| ---------------------------------------------------------------- | -------------------------------------- |
| [Documentation Index](00-start-here/README.md)                   | Navigate all docs by role and topic    |
| [System at a Glance](00-start-here/system-at-a-glance.md)        | One-page architecture, services, flows |
| [Onboarding in 5 Minutes](00-start-here/onboarding-5-minutes.md) | Setup, first run, key commands         |

### Layer B: Business & Product Context

| Document                                                                                         | Purpose                                                                                                                        |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| [Product Vision](01-executive-context/product-vision.md)                                         | Mission, goals, KPIs, positioning                                                                                              |
| [Business Overview](01-executive-context/business-overview.md)                                   | Problem, market, personas, business rules, glossary                                                                            |
| [Business Numbers](business/README.md)                                                           | Plan allowances, margin model, credit terms, top-up pricing, refund policy — the authoritative dollar figures                  |
| [Flagship Features](02-business-product/flagship-features.md)                                    | The 15 flagships, each traced to wired code, with limits and gaps (canonical)                                                  |
| [Runtime Managed Connector Providers](features/runtime-managed-connector-providers/00-intake.md) | Admin-managed OpenAI-compatible providers, runtime identity, acceptance scope and open release lanes                           |
| [Provider Management Change Record](changes/2026-10-03-runtime-managed-connector-providers.md)   | Before/after decision, traced paths and verification evidence for the provider-management batch                                |
| [Knowledge Wiki Index](wiki/index.md)                                                            | Category index linking product, architecture, operations and delivery knowledge to canonical homes                             |
| [Chat Competitive Benchmark](02-business-product/chat-competitive-benchmark-2026-09.md)          | First-party chat-feature matrix vs ChatGPT, Claude, Gemini, Kimi, Perplexity — checked 2026-09-29, perishable                  |
| [Requirements Register](02-business-product/requirements-register.md)                            | Positioning and cross-cutting requirements: current, changed, missing, dropped                                                 |
| [Drift Log](02-business-product/drift-log.md)                                                    | Every change of product or business direction, append-only                                                                     |
| [Video, Voice and Vendor Tools Spec](02-business-product/video-voice-and-vendor-tools-spec.md)   | Multi-scene video, voice chain, music, speech to text and vendor search and code tools: owner answers, what is OFF, known gaps |
| [User Personas](02-business-product/user-personas.md)                                            | 5 personas with workflows and RBAC mapping                                                                                     |
| [Feature Inventory](02-business-product/feature-inventory.md)                                    | Current feature domains with stories and acceptance criteria                                                                   |
| [User Journeys](02-business-product/user-journeys.md)                                            | End-to-end user journeys with error paths                                                                                      |

### Layer C: Technical Architecture

| Document                                                          | Purpose                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [System Architecture](03-architecture/system-architecture.md)     | Context diagram, containers, principles, data ownership                     |
| [System Overview](03-architecture/system-overview.md)             | Runtime topology, storage, and communication patterns                       |
| [Message Flow](03-architecture/message-flow.md)                   | End-to-end message lifecycle with sequence diagram                          |
| [End-to-End Data Flow](03-architecture/end-to-end-data-flow.md)   | A message's journey across services/RabbitMQ/SSE; cross-service bug tracing |
| [Routing Engine](03-architecture/routing-engine.md)               | 7 routing modes, AUTO deep-dive, policies, fallback                         |
| [Event Bus](03-architecture/event-bus.md)                         | RabbitMQ topology, all events, DLQ, retry strategy                          |
| [Security Architecture](03-architecture/security-architecture.md) | JWT, RBAC, encryption, threat model                                         |

### Layer D: Backend & Frontend

| Document                                                                            | Purpose                                                                                                                |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Services Index](04-backend/services-index.md)                                      | All <!-- count:services -->23<!-- /count --> services: ports, DBs, controllers, events, dependencies                   |
| [Controllers Reference](04-backend/controllers-reference.md)                        | Every route across all services                                                                                        |
| [Backend Coding Standards](04-backend/coding-standards.md)                          | Layer rules, Oxlint, extraction, error handling                                                                        |
| [Shared Packages](04-backend/shared-packages.md)                                    | shared-types, shared-constants, shared-rabbitmq, shared-auth                                                           |
| [Workspace Service Guide](04-backend/service-guide-workspace.md)                    | Workspace sync, search, actions, OAuth                                                                                 |
| [Agent Service Guide](04-backend/service-guide-agent.md)                            | Local agent sessions, approvals, repos, file events                                                                    |
| [Frontend Architecture](05-frontend/frontend-architecture.md)                       | Page->Hook->Service->Repo pattern, state management, i18n                                                              |
| [Frontend Coding Standards](05-frontend/coding-standards.md)                        | Component/hook/query patterns                                                                                          |
| [PWA Update Banner](05-frontend/pwa-update-banner.md)                               | How a new version is offered, and why it asks only once                                                                |
| [Trial Banner Dismissal](05-frontend/trial-banner-dismissal.md)                     | Snooze / hide-forever for the trial banner, and when it returns                                                        |
| [Observability Page](05-frontend/observability-page.md)                             | Service status (state, uptime, incidents) and usage, admin-only                                                        |
| [Admin Model Billing and Exposure](05-frontend/admin-model-billing-and-exposure.md) | Credit / Included badge source, responsive Model exposure panel                                                        |
| [Plugins: Installs and Admin](05-frontend/plugins-installs.md)                      | Install flow, Installed page, settings sheet, admin console, plan caps                                                 |
| [Sign-up Abuse Defences](05-frontend/sign-up-abuse-defences.md)                     | Bot checks (proof-of-work, Turnstile, reCAPTCHA), device fingerprint, refusal copy, admin page (ADR-222)               |
| [Admin Registry Settings](05-frontend/admin-registry-settings.md)                   | Generic admin settings page `/admin/settings/[scope]`: server-sent bounds, reason, version conflict, history (ADR-295) |
| [Incident 2026-11-27](security/incident-2026-11-27-open-ports-and-signup-farm.md)   | Open ports + sign-up farm: findings, containment, follow-ups (rules/68)                                                |

### Layer E: Data & Integrations

| Document                                                  | Purpose                                                                                                   |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Database Reference](06-data/database-reference.md)       | Service databases, tables, relationships, migrations                                                      |
| [Media Tools Settings](06-data/media-tools-settings.md)   | Every `media.*`, `chat.vendor*`, `file.compose.*`, `file.stt.*` and margin setting with default and range |
| [Environment Variables](06-data/environment-variables.md) | Active env vars with defaults and security notes                                                          |
| [Provider Catalog](07-integrations/provider-catalog.md)   | OpenAI, Anthropic, Gemini, DeepSeek, Ollama setup and capabilities                                        |

### Layer F: DevOps, Testing & Operations

| Document                                                                                | Purpose                                                                                                   |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Build System (tsgo)](08-runtime-devops/build-system.md)                                | tsgo + tsc-alias toolchain, scripts, tsconfig, CI, gotchas                                                |
| [Docker Guide](08-runtime-devops/docker-guide.md)                                       | Dev stack, hot reload, startup order, troubleshooting                                                     |
| [CI/CD Pipeline](08-runtime-devops/ci-cd-pipeline.md)                                   | Every CI job, what it proves, how a red job blocks release                                                |
| [Local artifacts policy](08-runtime-devops/local-artifacts-policy.md)                   | Test copies, logs and reports on the work computer: what each is for, when to delete it                   |
| [Nginx Reference](08-runtime-devops/nginx-reference.md)                                 | Route mappings, SSE config, security headers                                                              |
| [Port & Service Map](08-runtime-devops/port-service-map.md)                             | Every process: port, datastore, prisma yes/no                                                             |
| [Testing Strategy](09-testing/testing-strategy.md)                                      | Test pyramid, inventory, commands, coverage                                                               |
| [Testing Overview](09-testing/testing-overview.md)                                      | T1-T7 mandate, QA scripts, DTO fuzz, DB/log verification                                                  |
| [UAT Guide](10-uat-acceptance/uat-guide.md)                                             | End-to-end test scenarios                                                                                 |
| [Business Acceptance](10-uat-acceptance/business-acceptance.md)                         | Per-feature checklists, go-live criteria, rollback plan                                                   |
| [Runbooks Index](11-runbooks/README.md)                                                 | Symptom -> runbook decision tree (30 runbooks)                                                            |
| [Troubleshooting](11-runbooks/troubleshooting.md)                                       | Problem categories with solutions                                                                         |
| [Operational Runbooks](11-runbooks/operational-runbooks.md)                             | Procedures: add provider, backup, rotate secrets, etc.                                                    |
| [Media Job Stuck Or Vendor Down](11-runbooks/runbook-media-job-stuck-or-vendor-down.md) | A video, voice, music or picture job is stuck, or a vendor is down: money hold, switches, migration order |

### Layer G: Reference

| Document                                                                                 | Purpose                                                                                                                                       |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [API Reference](12-reference/api-reference.md)                                           | Every endpoint: method, path, schema, errors                                                                                                  |
| [Chat API Reference](12-reference/api-reference-chat.md)                                 | Chat routes including orchestration modes                                                                                                     |
| [Workspace API Reference](12-reference/api-reference-workspace.md)                       | Workspace routes and examples                                                                                                                 |
| [Agent API Reference](12-reference/api-reference-agent.md)                               | Agent routes and approval flow                                                                                                                |
| [Health API Reference](12-reference/api-reference-health.md)                             | Aggregated and per-service health                                                                                                             |
| [Error Catalog](12-reference/error-catalog.md)                                           | Error codes with retry guidance                                                                                                               |
| [ADR Index](13-adr/adr-index.md)                                                         | Architecture decisions with rationale                                                                                                         |
| [Technical Debt](14-risk-debt/technical-debt.md)                                         | Debt items with severity and prioritization                                                                                                   |
| [Risk Register](14-risk-debt/risk-register.md)                                           | Risks with scores and mitigations                                                                                                             |
| [Chat Pipeline Audit](14-risk-debt/chat-pipeline-audit-2026-09.md)                       | Root-cause map for the chat reliability programme                                                                                             |
| [Chat Pipeline Baseline](14-risk-debt/chat-pipeline-baseline-2026-09.md)                 | Measured idle traffic and payloads it is judged against                                                                                       |
| [Coding Agent Backend Decisions](14-risk-debt/coding-agent-backend-decisions-2026-10.md) | Parity items that need a product, money or security decision (F095, F097, F098, F099 rest, F100, F101, F108), with a recommended default each |
| [Chat Capability Audit](14-risk-debt/chat-capability-audit-2026-09.md)                   | Claim-vs-code verdict per chat capability (A–X) for the chat-supremacy program; each batch updates its row                                    |
| [Chat Pipeline SLOs](14-risk-debt/chat-pipeline-slos-2026-09.md)                         | Objectives derived from those measurements, with the test or check that guards each one                                                       |
| [AI Context Pack](15-ai-context/ai-context-pack.md)                                      | Optimized for AI coding agents                                                                                                                |
| [Codebase Navigation](15-ai-context/codebase-navigation.md)                              | Where to find everything                                                                                                                      |

---

## Security Watchdog

Start at the [service guide](04-backend/service-guide-security-watchdog.md#watchdog-documents), which lists every
watchdog document. Operators start at the [dashboard guide](05-frontend/watchdog-dashboard-guide.md).

---

## Current Platform Additions

These docs now reflect the latest additions to the active platform surface:

- `claw-workspace-service` for workspace connectors, OAuth, sync, search, and action approvals
- `claw-agent-service` for local agent sessions, command approvals, repos, and file events
- advanced chat orchestration endpoints including `parallel`, `consensus`, `escalation-chain`, `repair`, `decompose`, `best-of-n`, `cost-ensemble`, `verify`, `role-pack`, and `pipeline`
- routing replay and judge/referee flows for continuous quality tuning
- adaptive routing priors derived from telemetry and replay data
- expanded runtime topology with 13 PostgreSQL databases and the full 33-container dev stack

---

## Legacy Docs (Pre-existing)

These documents were created during earlier architecture audits:

- [Master Audit](MASTER_AUDIT.md)
- [Backend Architecture](BACKEND_ARCHITECTURE.md)
- [Frontend Architecture](FRONTEND_ARCHITECTURE.md)
- [Routing Architecture](ROUTING_ARCHITECTURE.md)
- [Memory & Context Architecture](MEMORY_CONTEXT_ARCHITECTURE.md)
- [File Support Architecture](FILE_SUPPORT_ARCHITECTURE.md)
- [Logging & Observability](LOGGING_OBSERVABILITY_ARCHITECTURE.md)
- [Docker & DevOps](DOCKER_DEVOPS_ARCHITECTURE.md)
- [Testing & QA](TESTING_QA_ARCHITECTURE.md)
- [Security Hardening](SECURITY_HARDENING_ARCHITECTURE.md)
- [Release Readiness Scorecard](RELEASE_READINESS_SCORECARD.md)
- [Operating Rules](OPERATING_RULES.md)
- [Full Lifecycle Audit](FULL_LIFECYCLE_AUDIT.md)
- [Forward Development Plan](FORWARD_DEVELOPMENT_PLAN.md)

---

## Indexes of records, and documents not listed above

- [QA evidence records](qa-evidence/README.md)
- [Change records](changes/README.md)
- [Decision records](13-adr/adr-index.md)
- [Architecture](ARCHITECTURE.md)
- [ClawAI — Audit Gaps (Phase 2 Documentation TODO)](AUDIT_GAPS.md)
- [Changelog](CHANGELOG.md)
- [Local-runtime rich-progress — user-facing summary](LOCAL_RUNTIME_PROGRESS.md)
- [ADR: Local-runtime rich-progress — extend the cloud rich-progress system](LOCAL_RUNTIME_PROGRESS_ADR.md)
- [Local-runtime rich-progress — experiment report](LOCAL_RUNTIME_PROGRESS_EXPERIMENT_REPORT.md)
- [Production Deployment](PRODUCTION_DEPLOYMENT.md)
- [Audit Prompt Pack — Usage Order](USAGE_ORDER.md)
- [Other documents, by folder](other-documents.md)

## Documentation Maintenance

- **Update trigger**: Any code change that affects architecture, APIs, config, or business rules
- **Owner**: The engineer making the change is responsible for updating relevant docs
- **CLAUDE.md**: Always the single source of truth for coding rules and development lifecycle
- **Review**: Doc updates should be part of PR review
