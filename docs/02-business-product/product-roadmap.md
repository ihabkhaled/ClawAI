# Product Roadmap

## Current State (v0.2.0, April 2026)

ClawAI is a fully functional local-first AI orchestration platform with <!-- count:services -->23<!-- /count --> NestJS microservices, a Next.js frontend, and comprehensive infrastructure. The platform is in active development with most features at GA status.

---

## What Is Done

### Core Platform (GA)

- <!-- count:services -->23<!-- /count --> microservices, each owning its own database
- Next.js 16 frontend with React 19, TanStack Query, Zustand
- Nginx reverse proxy with 20+ route mappings
- Docker Compose deployment (~22 containers)
- Pre-commit quality gates (Prettier + Oxlint + TypeScript + Build + Test)
- GitHub Actions CI/CD (lint -> typecheck -> test -> build)

### Chat & Messaging (GA)

- Thread management with per-thread settings
- Message sending with full routing pipeline
- Real-time SSE streaming
- File attachments, context packs, system prompts
- Temperature/max tokens configuration
- Regenerate, feedback, routing transparency

### Intelligent Routing (GA)

- 7 routing modes with Ollama-powered AUTO mode
- Category-aware routing (64 keywords)
- Dynamic prompt building from installed models
- Routing policies with priority system
- Heuristic fallback (10s timeout)
- Full fallback chain (primary -> fallback -> local -> error)

### Memory System (GA)

- Automatic extraction (FACT/PREFERENCE/INSTRUCTION/SUMMARY)
- Deduplication check
- CRUD with enable/disable
- Context packs with ordered items
- Integration into context assembly

### Model Catalog (GA)

- 30 models across 6 categories
- Real-time SSE download progress
- Role assignment (7 roles)
- Auto-pull on startup (configurable)

### Connectors (GA)

- 5 cloud providers (OpenAI, Anthropic, Gemini, DeepSeek, xAI)
- AES-256-GCM API key encryption
- Connection testing, model sync, health monitoring

### Image Generation (GA)

- 3 providers (DALL-E 3, Gemini Image, local SD)
- Intent detection (90+ keywords)
- Reference image support

### Auth & Security (GA)

- JWT + refresh token rotation
- RBAC (ADMIN/OPERATOR/VIEWER)
- Argon2 password hashing
- Rate limiting, Helmet headers, Zod validation

### Observability (GA)

- Audit logging (10 event types)
- Usage ledger tracking
- Health aggregation from all services
- Server/client log collection (30-day TTL)

### i18n (GA)

- 9 languages (EN, AR, DE, ES, FR, HI, IT, PT, RU)
- Full RTL support for Arabic

---

## What Is In Progress

### File studio (built 2026-12-22, not deployed)

- Convert, edit, combine and send files from a short chat message ([specification](file-generation-spec.md))
- Next: deploy in the order of the [runbook](../11-runbooks/runbook-convert-worker.md#first-deploy), test end to end, screenshots and video for the page
- Waits for more server memory: Office to PDF with the same layout, running code, removing a picture's background

### Video, voice, music and vendor tools (built 2026-12-24, never run end to end, video OFF)

- Multi-scene video, voice chain, music with a backup, speech-to-text chain, vendor web search and code runs ([specification](video-voice-and-vendor-tools-spec.md))
- Not done: the pictures step of a project is always skipped; the quality check is off by default; the storyboard writer uses the admin planner models, not the model the user picked; nothing is tried with a real vendor. Voice, music, captions and the judge were wired during this work and are not run yet
- Next: finish the multi-scene part, decide the money wording (ADR-329 says charged at Start, the code holds per step), then turn on the switches in the order of the [runbook](../11-runbooks/runbook-media-job-stuck-or-vendor-down.md), run it on a test account, then show the public page

### Self-healing coding agent (owner brief, 2026-11-28; in progress)

Parity with Claude Code, Codex, Cursor and Antigravity, a main model with two
supporting reviewer models, and a separate 24/7 agent that turns every opt-in,
redacted failure report into a ticket, a tested fix and a release. Security is
built first. Plan (four pillars, milestones M0-M7, batches K1-K3 and B0-B9):
[`docs/implementation/self-healing-coding-agent-plan.md`](../implementation/self-healing-coding-agent-plan.md);
requirement ledger:
[`docs/implementation/self-healing-coding-agent-ledger.md`](../implementation/self-healing-coding-agent-ledger.md);
the owner's master prompt pack:
[`docs/implementation/wolverine-master-prompt/`](../implementation/wolverine-master-prompt/README.md);
competitor research:
[`docs/implementation/coding-agent-parity-research-2026-11.md`](../implementation/coding-agent-parity-research-2026-11.md).

State on 2026-12-24: the harness work ships in extension releases (1.151.0 is the latest). The intake service
(`claw-incident-service`) is built with every switch off. The part that prepares fixes is not built
([REQ-HEAL-001](requirements-register.md)).

---

## Technical Debt Priorities

### Immediate (Critical)

1. **TD-017**: No automated backup strategy for 9 PG + 3 MongoDB databases

### Next Sprint (High)

2. **TD-008**: done 2026-12-11 (ADR-279): the refresh token is an HttpOnly cookie
3. **TD-014**: Single-instance services -- plan HA strategy
4. **TD-001**: ChatExecutionManager complexity (17, limit 15)
5. **TD-003**: detectImageFollowUp complexity (28, limit 15)
6. **TD-005**: Manager classes under-tested
7. **TD-011**: Context assembly N+1 HTTP calls

### Planned (Medium)

8. **TD-010**: Rate limiting per-user vs global
9. **TD-012**: Ollama router adaptive timeout
10. **TD-015**: Single RabbitMQ instance
11. **TD-016**: No database connection pooling
12. **TD-020**: No graceful shutdown handling

---

## Planned Features (Not Yet Started)

### ClawAI Threads (Owner-approved plan, 2026-10-04)

Research-backed articles from private chat, isolated multi-model generation,
owner-approved publishing, moderated community actions, and independent
discovery. The eight-batch delivery plan and launch gates are in
[`docs/superpowers/plans/2026-10-04-clawai-threads-implementation-plan.md`](../superpowers/plans/2026-10-04-clawai-threads-implementation-plan.md).

### Short-Term (Next Quarter)

| Feature                | Priority | Description                                           |
| ---------------------- | -------- | ----------------------------------------------------- |
| Automated Backups      | Critical | pg_dump/mongodump cron jobs with off-host storage     |
| httpOnly Cookie Auth   | Done     | Shipped 2026-12-11 (ADR-279)                          |
| Per-User Rate Limiting | High     | Throttle by user ID, not just IP                      |
| Spending Alerts        | High     | Notify admins when cloud API spend exceeds thresholds |
| Spending Limits        | High     | Configurable per-user and global spending caps        |
| Batch Context Fetch    | Medium   | Reduce N+1 HTTP calls in context assembly             |

### Medium-Term (2-3 Quarters)

| Feature                     | Priority | Description                                            |
| --------------------------- | -------- | ------------------------------------------------------ |
| Streaming Responses         | High     | Token-by-token streaming instead of wait-for-complete  |
| Shared Context Packs        | Medium   | Organization-wide context packs (not just user-scoped) |
| Conversation Search         | Medium   | Full-text search across all threads and messages       |
| Model Performance Dashboard | Medium   | Track accuracy, latency, cost per model over time      |
| Export Conversations        | Medium   | Download thread history as PDF/MD/JSON                 |
| Webhook Integrations        | Medium   | Trigger external webhooks on events                    |

### Long-Term (6+ Months)

| Feature                  | Priority | Description                                            |
| ------------------------ | -------- | ------------------------------------------------------ |
| Kubernetes Deployment    | High     | Production-grade orchestration with horizontal scaling |
| Multi-Tenant Support     | Medium   | Organization-level isolation for SaaS deployment       |
| Agent Tool Use           | Medium   | Allow AI to execute code, browse web, call APIs        |
| RAG Pipeline             | Medium   | Vector search over uploaded documents                  |
| Custom Model Fine-Tuning | Low      | Fine-tune local models on organization data            |
| Plugin System            | Low      | Third-party extensions for providers and features      |

---

## Version History

| Version | Date       | Highlights                                                                        |
| ------- | ---------- | --------------------------------------------------------------------------------- |
| v0.2.0  | 2026-04-09 | Model catalog (30 models), download manager, category-aware routing               |
| v0.1.x  | 2026-03-xx | Image generation, file generation scaffolding, services complete (17 at the time) |
| v0.0.x  | 2026-02-xx | Core platform: chat, routing, memory, connectors, auth, audit                     |
