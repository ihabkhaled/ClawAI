# ClawAI Feature Catalog

Complete catalog of every feature in the platform with status, description, and user stories.

Last updated: 2026-04-11 (section 15 added 2026-12-24; sections 1 to 14 are not re-verified)

> **Superseded as the headline list.** The current flagships, each traced to wired
> code, are in [flagship-features.md](flagship-features.md) (audited 2026-09-26,
> [ADR-126](../13-adr/adr-126-every-ai-one-workspace-positioning.md)). This catalog
> remains the broad per-feature list and is not re-verified.

---

## Feature Status Legend

| Status     | Meaning                                       |
| ---------- | --------------------------------------------- |
| GA         | Generally available, production-ready         |
| Beta       | Functional, may have rough edges              |
| Scaffolded | Code structure exists, partial implementation |
| Planned    | Not yet implemented                           |

---

## 1. Chat & Messaging

| #     | Feature                        | Status | Description                                                                                                                    |
| ----- | ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| F-001 | Thread Management              | GA     | Create, list, update, delete chat threads with per-thread settings                                                             |
| F-002 | Message Sending                | GA     | Send messages, receive AI responses with full routing pipeline                                                                 |
| F-003 | Real-Time SSE Streaming        | GA     | Server-Sent Events for live response delivery                                                                                  |
| F-004 | Model Selector                 | GA     | Grouped dropdown: AUTO + provider groups with all synced models                                                                |
| F-005 | File Attachments               | GA     | Attach up to 10 uploaded files per message for AI analysis                                                                     |
| F-006 | Context Pack Attachment        | GA     | Attach up to 10 curated knowledge packs per thread                                                                             |
| F-007 | System Prompt                  | GA     | Custom system prompt per thread (max 10,000 chars)                                                                             |
| F-008 | Temperature & Max Tokens       | GA     | Per-thread creativity (0-2) and response length (1-32,000)                                                                     |
| F-009 | Regenerate Response            | GA     | Re-execute routing and generation for any assistant message, with the same model, AUTO, or any model the plan allows (ADR-132) |
| F-010 | Message Feedback               | GA     | Thumbs up/down on individual AI responses                                                                                      |
| F-011 | Routing Transparency           | GA     | Expandable badge showing confidence, reason tags, privacy/cost class                                                           |
| F-012 | Thinking Indicator             | GA     | Visual indicator while polling for AI response (3-min max)                                                                     |
| F-013 | Parallel Multi-Model Compare   | GA     | Send one prompt to 2-5 models simultaneously, view side-by-side responses                                                      |
| F-014 | Auto Re-Routing on Weak Answer | GA     | Detects weak responses (short, repetitive, refusal) and re-routes to fallback provider automatically                           |
| F-015 | Judge-and-Referee Layer        | GA     | Generator-critic-judge pipeline: second model critiques, local judge accepts/revises/escalates                                 |
| F-016 | Consensus Response Mode        | GA     | Collects multiple candidate answers and synthesizes a consensus result                                                         |
| F-017 | Escalation Chain               | GA     | Starts with lower-cost or faster models, escalates to stronger ones when thresholds are not met                                |
| F-018 | Answer Repair and Verification | GA     | Repair, verify, and best-of-n style quality workflows before final delivery                                                    |
| F-019 | Role Packs and Pipelines       | GA     | Multi-role prompt packs and staged response pipelines                                                                          |

### User Stories

- **F-001**: "As a user, I want to create themed threads with custom routing so each conversation is optimized for its purpose."
- **F-002**: "As a developer, I want to send a coding question and get routed to Claude Sonnet automatically."
- **F-003**: "As a user, I want to see the AI response appear without refreshing the page."
- **F-004**: "As a user, I want to browse all available models grouped by provider and pick the best one."
- **F-005**: "As an analyst, I want to attach a CSV file and ask questions about its contents."
- **F-006**: "As a developer, I want to attach my project's coding standards so the AI follows them."
- **F-009**: "As a user, I want to regenerate a poor response to get a better answer."
- **F-010**: "As a user, I want to rate responses so the platform can track quality over time."
- **F-011**: "As a privacy-conscious user, I want to verify each message was processed locally."
- **F-013**: "As a power user, I want to send the same prompt to Claude, GPT, and Gemini simultaneously and compare their responses side by side."
- **F-014**: "As a user, I want the system to automatically try a better model when the first one gives a weak or broken response, without me having to click Regenerate."
- **F-015**: "As a developer, I want my coding responses verified by a second model before delivery so I can trust the output without manual review."
- **F-016**: "As an analyst, I want the platform to compare several candidate answers and return the best merged result."
- **F-017**: "As a cost-conscious user, I want the system to start cheap and escalate only when the answer quality is not good enough."
- **F-018**: "As a developer, I want a broken answer repaired or verified before it reaches me."
- **F-019**: "As a power user, I want staged workflows and multi-role prompting for more structured results."

---

## 2. Intelligent Routing

| #     | Feature                   | Status | Description                                                                            |
| ----- | ------------------------- | ------ | -------------------------------------------------------------------------------------- |
| F-020 | AUTO Routing Mode         | GA     | Ollama-powered task classification with Zod-validated output                           |
| F-021 | 7 Routing Modes           | GA     | AUTO, MANUAL_MODEL, LOCAL_ONLY, PRIVACY_FIRST, LOW_LATENCY, HIGH_REASONING, COST_SAVER |
| F-022 | Heuristic Fallback        | GA     | Deterministic keyword-based routing when Ollama times out (10s)                        |
| F-023 | Category-Aware Routing    | GA     | 64 keywords across coding (28), reasoning (21), thinking (15)                          |
| F-024 | Dynamic Prompt Building   | GA     | Router prompt built from installed models, cached 5 min                                |
| F-025 | Routing Policies          | GA     | Admin-defined rules with priority, conditions, and overrides                           |
| F-026 | Route Evaluation          | GA     | Test routing decisions without sending actual messages                                 |
| F-027 | Decision History          | GA     | Paginated routing decision audit trail per thread                                      |
| F-028 | Image Intent Detection    | GA     | 90+ keywords for image generation routing                                              |
| F-029 | File Generation Detection | GA     | A model reads the request; keywords are only the fallback                              |
| F-030 | Fallback Chain            | GA     | Primary -> fallback -> local Ollama -> error                                           |
| F-031 | Provider Health Check     | GA     | Only routes to healthy, active connectors                                              |
| F-032 | Routing Replay Lab        | GA     | Re-run historical routing decisions against the current router and compare old vs new  |

### User Stories

- **F-020**: "As a user, I want the system to automatically pick Claude for coding and Gemini for data analysis."
- **F-025**: "As an admin, I want to create a policy that forces all financial queries to LOCAL_ONLY."
- **F-026**: "As an admin, I want to test what routing decision would be made for 'debug this Python function' without sending a message."
- **F-032**: "As an admin, I want to replay last week's routing decisions against the current router to measure improvement after adding new models."

---

## 3. Memory System

| #     | Feature                      | Status | Description                                                                 |
| ----- | ---------------------------- | ------ | --------------------------------------------------------------------------- |
| F-040 | Automatic Memory Extraction  | GA     | Ollama extracts FACT/PREFERENCE/INSTRUCTION/SUMMARY from completed messages |
| F-041 | Memory CRUD                  | GA     | List, create, update, enable/disable, delete user-scoped memories           |
| F-042 | Memory Deduplication         | GA     | Semantic dedup check before storing new memories                            |
| F-043 | Context Assembly Integration | GA     | Memories included in every prompt (limit 20, enabled only)                  |
| F-044 | Context Packs                | GA     | Curated collections of text items and file references                       |
| F-045 | Context Pack CRUD            | GA     | Create, list, update, delete packs with ordered items                       |
| F-046 | Memory Type Filtering        | GA     | Filter by FACT, PREFERENCE, INSTRUCTION, SUMMARY                            |

### User Stories

- **F-040**: "As a user, I want the system to remember that I prefer TypeScript so it uses it in code examples without being told."
- **F-044**: "As a developer, I want to create a 'Project Architecture' context pack with key decisions."
- **F-041**: "As a privacy-conscious user, I want to disable memories containing sensitive information."

---

## 4. Model Catalog & Management

| #     | Feature               | Status | Description                                                    |
| ----- | --------------------- | ------ | -------------------------------------------------------------- |
| F-060 | Model Catalog Browse  | GA     | 30 models across 6 categories with search and filters          |
| F-061 | Model Download        | GA     | Pull models from catalog with real-time SSE progress           |
| F-062 | Download Management   | GA     | List active downloads, cancel in-progress pulls                |
| F-063 | Role Assignment       | GA     | Assign models to 7 roles (ROUTER, LOCAL_CODING, etc.)          |
| F-064 | Installed Models List | GA     | View all locally installed models with metadata                |
| F-065 | Auto-Pull on Startup  | GA     | Configurable via AUTO_PULL_MODELS env var                      |
| F-066 | Runtime Configuration | GA     | View/manage Ollama, vLLM, llama.cpp, LocalAI, ComfyUI runtimes |

### User Stories

- **F-060**: "As a developer, I want to browse coding models sorted by size so I can pick one that fits my GPU."
- **F-061**: "As an admin, I want to download DeepSeek R1 32B and see real-time progress."
- **F-063**: "As an admin, I want to assign Qwen 2.5 Coder as the LOCAL_CODING model."

---

## 5. Connectors (Cloud Providers)

| #     | Feature            | Status | Description                                     |
| ----- | ------------------ | ------ | ----------------------------------------------- |
| F-080 | Connector CRUD     | GA     | Add, edit, delete cloud provider connections    |
| F-081 | Connection Testing | GA     | Validate API key with a lightweight test call   |
| F-082 | Model Sync         | GA     | Discover available models from provider API     |
| F-083 | Health Monitoring  | GA     | Periodic health checks with status tracking     |
| F-084 | API Key Encryption | GA     | AES-256-GCM encryption at rest                  |
| F-085 | 5 Provider Support | GA     | OpenAI, Anthropic, Google Gemini, DeepSeek, xAI |

### User Stories

- **F-080**: "As an admin, I want to add my Anthropic API key so the team can use Claude."
- **F-082**: "As an admin, I want to sync models so new Claude releases appear automatically."

---

## 6. File Management

| #     | Feature                | Status | Description                                                |
| ----- | ---------------------- | ------ | ---------------------------------------------------------- |
| F-100 | File Upload            | GA     | Documents, sheets, pictures, audio, video and archives     |
| F-101 | File Chunking          | GA     | Automatic chunking for context injection                   |
| F-102 | File List              | GA     | Paginated list with filename, size, type, ingestion status |
| F-103 | File Context Injection | GA     | Chunks included in prompt during context assembly          |

### User Stories

- **F-100**: "As an analyst, I want to upload a 2MB CSV file for AI-assisted analysis."
- **F-101**: "As a user, I want uploaded files automatically chunked so the AI can reference them."

---

## 7. Image Generation

| #     | Feature                  | Status | Description                                                                                  |
| ----- | ------------------------ | ------ | -------------------------------------------------------------------------------------------- |
| F-120 | Multi-Provider Image Gen | GA     | Gemini 2.5 Flash Image, OpenAI gpt-image-1, xAI grok-imagine-image, Stable Diffusion (local) |
| F-121 | Image Intent Routing     | GA     | AUTO mode detects image requests and routes to image providers                               |
| F-122 | Reference Image Support  | GA     | Generate variations based on attached reference images                                       |
| F-123 | Image Generation History | GA     | View all past generations with prompts and results                                           |
| F-124 | Retry & Alternate        | GA     | Retry with same provider or try a different image model                                      |

### User Stories

- **F-120**: "As a user, I want to say 'generate a logo for my app' and get an image."
- **F-122**: "As a designer, I want to upload a reference image and generate variations."

---

## 8. File Generation

| #     | Feature              | Status | Description                                                       |
| ----- | -------------------- | ------ | ----------------------------------------------------------------- |
| F-140 | File Creation        | GA     | PDF, Word, Excel, PowerPoint, CSV, HTML, Markdown, TXT, JSON, ZIP |
| F-141 | Two-Phase Generation | GA     | A model writes the content; a renderer makes the real file        |
| F-142 | File Download        | GA     | Owner-only downloads that expire; the file can be rebuilt         |
| F-143 | Intent Detection     | GA     | A model reads short requests in any language                      |
| F-144 | File Studio          | Beta   | Convert, edit, combine and send files. Built, not deployed        |

What each kind of file can become, the limits and what is left out on purpose: [file studio specification](file-generation-spec.md).

### User Stories

- **F-140**: "As an analyst, I want to say 'generate a CSV report of the analysis' and download the file."
- **F-141**: "As a user, I want to export my conversation summary as a PDF document."
- **F-144**: "As a user, I want to attach a file, type one word, and get the file I meant."

---

## 9. Workspace and External Context

| #     | Feature                   | Status | Description                                                          |
| ----- | ------------------------- | ------ | -------------------------------------------------------------------- |
| F-150 | Workspace Connector CRUD  | GA     | Create, update, test, sync, and remove workspace connectors          |
| F-151 | Workspace OAuth Flows     | GA     | OAuth init and callback flows for supported workspace providers      |
| F-152 | Workspace Search          | GA     | Search synced external objects for grounding and retrieval           |
| F-153 | Workspace Object Browser  | GA     | View synced issues, docs, files, messages, and related object detail |
| F-154 | Workspace Action Approval | GA     | Draft, approve, reject, and execute external workspace actions       |

### User Stories

- **F-150**: "As an operator, I want to connect GitHub, Jira, or Slack so chat can use live workspace context."
- **F-151**: "As an admin, I want OAuth-based provider setup rather than copying raw tokens around."
- **F-152**: "As a user, I want my answers grounded in synced workspace material."
- **F-154**: "As a team lead, I want creating an external issue or message to require explicit approval."

---

## 10. Local Agent Runtime

| #     | Feature                    | Status | Description                                                   |
| ----- | -------------------------- | ------ | ------------------------------------------------------------- |
| F-160 | Agent Session Registration | GA     | Register and monitor local desktop agent sessions             |
| F-161 | Command Approval Workflow  | GA     | Queue commands, approve/reject, execute, and record results   |
| F-162 | Repository Awareness       | GA     | Register and browse local repositories connected to a session |
| F-163 | File Event Reporting       | GA     | Stream local file-system changes from the CLI to the backend  |

### User Stories

- **F-160**: "As a developer, I want my local agent to show up in the UI as an active session."
- **F-161**: "As a user, I want every terminal command reviewed before my machine runs it."
- **F-162**: "As a maintainer, I want the platform to know which local repos are connected to an agent."
- **F-163**: "As a user, I want file changes on my machine visible to the platform for context and audit."

---

## 11. Authentication & Authorization

| #     | Feature                 | Status | Description                                           |
| ----- | ----------------------- | ------ | ----------------------------------------------------- |
| F-170 | JWT Authentication      | GA     | Short-lived access tokens with refresh token rotation |
| F-171 | RBAC (3 Roles)          | GA     | ADMIN, OPERATOR, VIEWER with per-endpoint enforcement |
| F-172 | Session Management      | GA     | Tracked sessions with IP, user agent, revocation      |
| F-173 | Argon2 Password Hashing | GA     | Memory-hard hashing resistant to GPU attacks          |
| F-174 | User Management         | GA     | Admin CRUD for user accounts, roles, status           |

---

## 12. Audit & Observability

| #     | Feature             | Status | Description                                            |
| ----- | ------------------- | ------ | ------------------------------------------------------ |
| F-180 | Audit Logging       | GA     | 10+ event types, immutable append-only logs in MongoDB |
| F-181 | Usage Ledger        | GA     | Token consumption tracking by provider, model, user    |
| F-182 | Health Dashboard    | GA     | Aggregated health from 14 downstream services          |
| F-183 | Server Logs         | GA     | Centralized backend logs with 30-day TTL               |
| F-184 | Client Logs         | GA     | Frontend log ingestion with 30-day TTL                 |
| F-185 | Request Correlation | GA     | X-Request-ID from frontend through all services        |

---

## 13. Settings & Preferences

| #     | Feature            | Status | Description                                                    |
| ----- | ------------------ | ------ | -------------------------------------------------------------- |
| F-200 | Theme Toggle       | GA     | Light/dark mode via CSS variables, system preference detection |
| F-201 | Language Selection | GA     | 9 languages: EN, AR, DE, ES, FR, HI, IT, PT, RU                |
| F-202 | RTL Support        | GA     | Full right-to-left layout for Arabic                           |
| F-203 | Password Change    | GA     | Authenticated password update                                  |
| F-204 | User Preferences   | GA     | Stored in User record, applied at login                        |

---

## 14. Infrastructure Features

| #     | Feature                   | Status | Description                                              |
| ----- | ------------------------- | ------ | -------------------------------------------------------- |
| F-220 | Docker Compose Deployment | GA     | Single-command startup for the 33-container dev stack    |
| F-221 | Nginx Reverse Proxy       | GA     | Route mappings for all backend services with SSE support |
| F-222 | Hot Reload Development    | GA     | Node --watch for source, auto-migration for Prisma       |
| F-223 | Pre-Commit Quality Gates  | GA     | Prettier + Oxlint + TypeScript + Build + Test            |
| F-224 | CI/CD Pipeline            | GA     | GitHub Actions: lint -> typecheck -> test -> build       |

---

## 15. Video, Voice, Music and Vendor Tools

Built 2026-12-24. On v1.334.0 read aloud, pictures, single video clips and music are live; read aloud (Grok, Google), pictures and clips were tried with real vendors, music and the ElevenLabs voice were not. Videos of several scenes are on for users: a filmed two-scene one and a drawn one passed live. Vendor web search and code tools are on for paid plans and are proven live only with an OpenAI model (2026-12-24); the Gemini code tool is not reliable yet, and Grok and Claude were not tried. "Scaffolded" below means the code and tests exist and the path is OFF or unproven. Spec: [video-voice-and-vendor-tools-spec.md](video-voice-and-vendor-tools-spec.md).

| #     | Feature                                | Status     | Description                                                                                                                             |
| ----- | -------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| F-230 | Multi-scene video project              | Beta       | Storyboard, scenes, assemble, check, deliver; one card in chat; switch `media.video.projectsEnabled`                                    |
| F-231 | Filmed scene ladder and drawn fallback | Scaffolded | Grok then Google for filmed scenes; a dearer vendor is never used silently, the scene is drawn instead                                  |
| F-232 | Free-plan drawn video                  | Scaffolded | One 15-second drawn video per month with the ClawAI end card; needs `media.video.motionEnabled`                                         |
| F-233 | Per-step money holds and media margin  | Scaffolded | Each paid step holds its own money; 20% margin on filmed video, music and pictures, added in auth-service                               |
| F-234 | Voice chain with admin slots           | Scaffolded | Four slots tried in order; the answer names the voice that spoke                                                                        |
| F-235 | Music with a backup model              | Scaffolded | Lyria 4 first, Lyria 3.5 as backup                                                                                                      |
| F-236 | Speech-to-text provider chain          | Scaffolded | Gemini, Groq, OpenAI in an admin-set order; word times kept for Highlights                                                              |
| F-237 | Vendor web search and code runs        | Scaffolded | The chat model's vendor searches or runs code during an answer; metered; CHAT and COMPARE only                                          |
| F-238 | Admin settings for all media tools     | Scaffolded | `media.*`, `chat.vendor*`, `file.compose.*`, `file.stt.*` in the settings registry                                                      |
| F-239 | Picture cards from cited pages         | Scaffolded | Small checked pictures under an answer, enlarged in place, with download and source link; needs `chat.answerPictures.enabled` (ADR-359) |

---

## Feature Count Summary

| Category              | GA     | Beta  | Scaffolded | Planned | Total   |
| --------------------- | ------ | ----- | ---------- | ------- | ------- |
| Chat & Messaging      | 19     | 0     | 0          | 0       | 19      |
| Intelligent Routing   | 13     | 0     | 0          | 0       | 13      |
| Memory System         | 7      | 0     | 0          | 0       | 7       |
| Model Catalog         | 7      | 0     | 0          | 0       | 7       |
| Connectors            | 6      | 0     | 0          | 0       | 6       |
| File Management       | 4      | 0     | 0          | 0       | 4       |
| Image Generation      | 5      | 0     | 0          | 0       | 5       |
| File Generation       | 4      | 1     | 0          | 0       | 5       |
| Workspace             | 5      | 0     | 0          | 0       | 5       |
| Local Agent Runtime   | 4      | 0     | 0          | 0       | 4       |
| Auth & Authz          | 5      | 0     | 0          | 0       | 5       |
| Audit & Observability | 6      | 0     | 0          | 0       | 6       |
| Settings              | 5      | 0     | 0          | 0       | 5       |
| Infrastructure        | 5      | 0     | 0          | 0       | 5       |
| Media tools           | 0      | 0     | 10         | 0       | 10      |
| **Total**             | **95** | **1** | **10**     | **0**   | **106** |
