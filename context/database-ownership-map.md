# Database Ownership Map

Review when a service schema or database container changes. Last verified: 2026-10-04.

**Each service owns its database. No service ever reads or writes another
service's DB.** Cross-service data flows only via HTTP (`/internal/*`) or
RabbitMQ. Ground truth: `.ai/manifests/services.json`
(`database`/`prismaModels`/`mongooseModels`), `docker-services.json` (the `pg-*`
and `mongodb` containers).

## Store types

- **16 PostgreSQL instances** (one per Postgres-backed service, pgvector-capable)
  via **Prisma 7.8**.
- **1 MongoDB** serving three services (audit, client-logs, server-logs) via
  **Mongoose**.
- **1 more MongoDB, `mongo-security-watchdog`**, owned only by `security-watchdog` (plain `mongodb` driver, own
  password and volume, no published port; ADR-274).
- **Redis** (caching) and **RabbitMQ** (bus) are shared infrastructure, not
  owned application data.
- `health-service` has **no database**.

Compose containers: `pg-auth`, `pg-chat`, `pg-connector`, `pg-routing`,
`pg-memory`, `pg-files`, `pg-ollama`, `pg-images`, `pg-file-generations`,
`pg-workspace`, `pg-agent`, `pg-research`, `pg-llamacpp`, `pg-payments`,
`pg-thread-generation`, `pg-threads`, `pg-plugin`, `pg-live`, plus `mongodb`, `redis`, `rabbitmq`, `clamav` (databases
compose files).

## Ownership table

| Service                 | DB                  | Key models (see services.json for full list)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| auth :4001              | Postgres            | User, Session, Role(+Permission), Plan(+FeatureRule/ModelAccess/PriceVersion), UserPlanAssignment, entitlement inbox/usage ledgers, SeedExecution, SystemSetting, **UserCreditWallet, CreditLedgerEntry, CreditPackage(+Version)** (PAYG wallet — ADR-078), **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-295)                                                                                                                                                                                                     |
| chat :4002              | Postgres            | ChatThread, ChatMessage, ChatDailyUsage, TurnCharge, BackgroundRun, ChatMessageContextReceipt, MessageAttachment, FileDeliveryRecord, **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-295)                                                                                                                                                                                                                                                                                                                           |
| connector :4003         | Postgres            | Connector, ConnectorModel, ConnectorHealthEvent, ModelSyncRun                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| routing :4004           | Postgres            | RoutingDecision (nullable indexed `user_id`, ADR-293: the account whose prompt text `message_content` holds, wiped on `user.deleted`), RoutingPolicy, RouterModelRegistry/Profile/Topic, ModelDeployment, CapabilityEvidence, RouterConfiguration/ChainEntry, SeedExecution, RouterLearnedScore, RouterCircuitBreaker, ReplayRun/Case, RoutingFeedback/Outcome, TaxonomyRole (19 models), **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-295)                                                                       |
| memory :4005            | Postgres (pgvector) | MemoryRecord, MemorySuggestion, MemoryUsage, MemoryAuditLog, MemoryPreference, ContextPack(+Item/Version/Usage/Attachment/Template), WorkspaceObjectEmbedding                                                                                                                                                                                                                                                                                                                                                                                          |
| file :4006              | Postgres            | File, FileChunk, DeletedAccount, **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-301)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| audit :4007             | Mongo               | AuditLog, UsageLedger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ollama :4008            | Postgres            | LocalModel, LocalModelRoleAssignment, ModelCatalogEntry, ModelDiscovery(Run/Candidate/Source), PullJob, RuntimeConfig                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| health :4009            | none                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| client-logs :4010       | Mongo               | ClientLog (TTL 30d)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| server-logs :4011       | Mongo               | ServerLog (TTL 30d)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| image :4012             | Postgres            | ImageGeneration, ImageGenerationAsset, ImageGenerationEvent, AudioGeneration, AudioGenerationAsset                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| file-generation :4013   | Postgres            | FileGeneration, FileGenerationAsset, FileGenerationEvent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| workspace :4014         | Postgres            | WorkspaceConnector(+Grant), WorkspaceObject(+Link), WorkspaceSyncRun, WorkspaceChain(+Run/Step), AiActionPolicy/ApprovalQueue, WebhookDelivery, and more (25 models)                                                                                                                                                                                                                                                                                                                                                                                   |
| agent :4015             | Postgres            | AgentSession, Device, PairingRequest, RefreshToken, TerminalCommand, CapabilityInvocation, AccessPolicy, Recipe(+Run/Step), ActivityMemoryEntry, Organization(+Member), Marketplace(Listing/Install) (20 models)                                                                                                                                                                                                                                                                                                                                       |
| research :4016          | Postgres            | SearchProvider, SearchRun, ResearchRun, FetchJob, PageCache, ResearchGovernanceConfig, ResearchPlanLimit, ResearchCostEntry (ids and counts only, 400 d), ResearchJobConfig, ResearchJobPlanLimit, ResearchJob, ResearchJobSource (background research, 30 d, ADR-253), **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-301)                                                                                                                                                                                         |
| llamacpp :4017          | Postgres            | FrontierCatalogEntry, BinaryRelease, PullJob, HardwareSnapshot, ModelLoadEvent, PreflightOverrideAudit, RuntimeConfig                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| payment :4018           | Postgres            | BillingCustomer, Subscription, CheckoutSession, PaymentTransaction, Invoice(+Line/Delivery), Refund, PaymentMethod, ProrationQuote, FxQuote, WebhookEvent, OutboxEvent, ReconciliationRun/Divergence, **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-295)                                                                                                                                                                                                                                                           |
| thread-generation :4020 | Postgres            | ThreadGenerationJob, ThreadGenerationAttempt, ThreadGenerationCheckpoint, ThreadModelCommunication, ThreadRevisionDraft, **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-301)                                                                                                                                                                                                                                                                                                                                        |
| plugin :4021            | Postgres            | PluginCatalogEntry, PluginVersion, PluginTool, PluginSetting; PluginInstall, PluginToolConsent, PluginCredential (ciphertext only), PluginInvocation (audit shape); servers later                                                                                                                                                                                                                                                                                                                                                                      |
| live :4022              | Postgres + Redis    | LiveStream, LiveProcessingRun, LiveTranscriptSegment, LiveFeedEvent(+Version), LiveTranslation, LiveMemorySnapshot, LiveViewerSession, LiveSessionCoverage, LiveEnhancement, LiveUsageMonth, LiveUsageCharge, LiveOwedCharge, LiveBillingState, LiveProviderCost, LivePolicyVersion, LiveRunTombstone, **HighlightSourceFetchConfig** (`highlight_source_fetch_config`, singleton, sealed API key of the paid YouTube fetch; ADR-302) + **HighlightSourceFetchDay** (`highlight_source_fetch_days`, paid calls per UTC day; no worker grant on either) |
| threads :4019           | Postgres            | ThreadPublication, ThreadPublicationRevision, ThreadPublicationSearchDoc (Board projection, ADR-177), **TunableSetting + TunableSettingHistory** (admin-editable settings, rule 76, ADR-301)                                                                                                                                                                                                                                                                                                                                                           |

## Migrations (Prisma services)

Run inside the owning service directory:

```bash
npm run migrate:dev      # prisma migrate dev --name <name>  (authoring)
npm run migrate          # prisma migrate deploy             (entrypoint)
npm run prisma:generate  # prisma generate
```

A schema change requires a **container rebuild** — the migration runs in the
service entrypoint (`~30s` downtime per the hot-reload matrix). See
[stack-and-toolchain.md](stack-and-toolchain.md).

## Rules

- Never write a query against another service's DB. Need its data? Call its
  `/internal/*` endpoint or subscribe to its events.
- All DB access lives in **repositories** (Prisma/Mongoose only, no raw SQL).
- Repositories never throw — they return data or null.
- Two services needing "the same" data means the boundary is wrong or one should
  own it and expose it. Do not duplicate a table across DBs.

## PAYG connector credit — who owns which half

The wallet is an **entitlement**, the top-up is **money**, and they live in
different databases on purpose.

| Concern                                   | Owner           | Tables / columns                                                                                                                                                                                                                                  |
| ----------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Balance, ledger, reservation, enforcement | auth :4001      | `user_credit_wallets`, `credit_ledger_entries`, `weighted_usage_records.{is_payg,credit_grant_micro_usd,credit_purchased_micro_usd}`                                                                                                              |
| The per-plan monthly allowance            | auth :4001      | `plans.monthly_provider_cost_ceiling_micro_usd` — **promoted** from a hidden margin control to the user-visible credit figure (ADR-078). It is the SAME number as `monthly_token_quota`, because `WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD`. |
| Purchasable packages + immutable prices   | auth :4001      | `credit_packages`, `credit_package_versions` (`active_key` partial-unique, same idiom as `PlanPriceVersion`)                                                                                                                                      |
| The purchase itself                       | payment :4018   | `checkout_sessions.{purpose=CREDIT_TOPUP,credit_package_id,credit_package_version_id,credit_micro_usd}`, `payment_transactions`, `invoices`                                                                                                       |
| Whether a provider costs money            | connector :4003 | `connectors.is_pay_as_you_go` — the RUNTIME authority; `PAYG_DEFAULT_PROVIDERS` is only the migration backfill (ADR-082)                                                                                                                          |
| What a model costs                        | routing :4004   | `model_cost_versions`                                                                                                                                                                                                                             |

`unbilled_thinking_records` (auth) is provider cost that is billed to nobody (ADR-267). No money path reads it.

`credit_ledger_entries` is **append-only**. A correction is a new compensating
row, never an edit — the wallet must always equal the sum of its ledger.
