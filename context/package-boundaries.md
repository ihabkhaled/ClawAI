# Package Boundaries

The <!-- count:sharedPackages -->10<!-- /count --> shared packages under `packages/` carry everything that crosses a service
boundary at compile time. Ground truth: `.ai/manifests/packages.json`,
`workspace-dependency-graph.json`.

## The three-way split rule

> **types → `@claw/shared-types` · values → `@claw/shared-constants` · functions
> → `@claw/shared-utilities`.**

If a type/value/function is used by two or more services, it belongs in the corresponding
package — never copied per service. If a utility lives identically in 2+
services, that is a bug: move it to `@claw/shared-utilities` and replace the
copies with imports (extend-don't-parallelize).

## The 6 packages

| Package                          | Owns                                                                                                                                                                                                                                                                                                                     | Internal deps                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **`@claw/shared-types`**         | TypeScript types, enums, event payloads, the `EventPattern` union, the `Permission` enum                                                                                                                                                                                                                                 | none (leaf)                                                      |
| **`@claw/shared-constants`**     | ports (`*_SERVICE_PORT`; the security watchdog's `SECURITY_WATCHDOG_HTTP_PORT` 4100 is deliberately outside that range), exchange name (`claw.events`), API prefix, service-name constants, pagination defaults, the fixed copyright line and address (`legal.constants.ts`, ADR-316)                                    | none (leaf)                                                      |
| **`@claw/shared-utilities`**     | domain-neutral functions: jwt verify, http-client (retry/backoff), crypto primitives, url-safety, regex/time/encoding helpers                                                                                                                                                                                            | shared-constants, shared-types                                   |
| **`@claw/shared-auth`**          | AuthGuard, RolesGuard, `@Public`, `@Roles`, `@CurrentUser` decorators                                                                                                                                                                                                                                                    | shared-types, shared-utilities                                   |
| **`@claw/shared-rabbitmq`**      | RabbitMQModule, RabbitMQService (publish/consume with retry + DLQ), StructuredLogger                                                                                                                                                                                                                                     | shared-constants, shared-types                                   |
| **`@claw/shared-entitlements`**  | plan feature gates (`allowCompareMode`, `allowJudgeMode`, `allowMemory`, …) enforced by chat `AccessControlService` + FE `useFeatureGates`                                                                                                                                                                               | shared-types                                                     |
| **`@claw/shared-settings`**      | typed settings registry: definitions, bounds validation, cached reader with last-known-good, seed planning, update contract (ADR-295, rule 76); pure TypeScript, no Nest or Prisma                                                                                                                                       | zod only                                                         |
| **`@claw/shared-settings-nest`** | the NestJS side of the registry: `TunableSettingsModule.register({...})` (seeder, Prisma repository, audited admin API, metrics, reader provider) and a controller factory; a service passes its registry, Prisma client, actor resolver, exception, metrics class and route prefix (ADR-300); Nest is a peer dependency | shared-settings, shared-rabbitmq, shared-types, shared-utilities |
| **`@claw/shared-convert`**       | what file-service needs to call the conversion worker and the worker needs to answer: every `convert.*` and `office-edit.*` setting, limits, the frame, schemas and `sendJob`                                                                                                                                            |
| **`@claw/shared-output-verify`** | `verifyOutput(...)`: the last check of a finished file before it is stored; never replaces the security scan (rule 73)                                                                                                                                                                                                   |

Recent additions to the leaf packages (2026-10-13): `shared-types` gained the `PLUGINS_*` permissions and the owner-only Thread generation
progress, save-proposal and observability page contracts; `shared-constants` gained `PLUGIN_SERVICE` / `PLUGIN_SERVICE_PORT` (4021);
`shared-entitlements` plan payloads carry `allowPlugins` and the `maxInstalledPlugins` / `maxUserMcpServers` limits, plus `maxPluginCallsPerDay` (the metered `PLUGIN_CALLS` allowance), where `null` = unlimited and `0` = disabled.
2026-12-23: `shared-constants` gained `INCIDENT_SERVICE` / `INCIDENT_SERVICE_PORT` (4024). 4023 is the convert worker, which is not a Nest service.
2026-12-25: `shared-types` `PaygReservationOutcome` gained the unmetered reason `ALREADY_CHARGED` (charge-once reserve).

2026-12-31: `shared-types` Deep research quote and admission result gained the report retention days (ADR-347).

2026-12-31: the Deep research job view and pricing types gained the top-up range and the video and second-review fields.

2026-12-31: Deep research pricing types gained the full-price line of the main job (ADR-347).

2026-12-31: `shared-types` and `shared-constants` gained the Deep research share-link types and redaction patterns (ADR-355).

2026-12-31: Deep research job types gained the owner pause fields (ADR-347).

2026-12-31: the public pricing-stage response gained the Deep research price range and trial fields (ADR-342).

2026-12-31: `UserNotificationKind` gained the paused deep research job notice and the pricing type the amounts shown before cancel or finish.

2026-12-31: deep research types gained the start card options (language and date scope), source marks and the matching enums.

2026-12-31: `shared-entitlements` helpers tell a model the plan covers from one only bought credit opens; automatic picks use only the first.

2026-12-31: `shared-utilities` gained `readStatedReasoning`, the thinking count a usage block states, so two missed thinking reports are billed.

2026-12-31: `shared-types` gained the web picture types and miss reasons for picture cards (switched off).

2026-12-31: deep research enums in `shared-types` follow the lease and report length fix (one shared report ceiling).

2026-12-31: the web picture types follow the stock agency block and the one-look picture check.

Dependency DAG (from the manifest): `shared-types` and `shared-constants` are
leaves; `shared-utilities` and `shared-rabbitmq` → both leaves;
`shared-entitlements` → `shared-types`; `shared-auth` → `shared-types` +
`shared-utilities`. No cycles.

## Who imports what

- **Every service** imports `shared-constants`, `shared-types`,
  `shared-utilities`.
- **All except health** import `shared-rabbitmq`.
- **`shared-entitlements`** is imported by audit, chat, connector, file, file-generation,
  llamacpp, memory, ollama, research, routing, server-logs, workspace.
- **`shared-auth`** is imported only by agent, payment, research, workspace.
- **`health`** imports `shared-utilities` **only**.

## Decision guide

| You have…                                                       | Put it in…                        |
| --------------------------------------------------------------- | --------------------------------- |
| A type/enum used by two or more services or in an event payload | `shared-types`                    |
| A constant/port/name used by two or more services               | `shared-constants`                |
| A pure function used by two or more services                    | `shared-utilities`                |
| An auth guard/decorator                                         | `shared-auth`                     |
| Event publish/consume plumbing                                  | `shared-rabbitmq`                 |
| A plan/entitlement gate                                         | `shared-entitlements`             |
| Something used by only ONE service                              | keep it **local** to that service |

## Who builds what (Dockerfiles)

A consumer's `Dockerfile` **and** `Dockerfile.dev` must each run
`npm run build` for every `@claw/shared-*` it declares. The image copies the
host's `packages/*/dist` (root `.dockerignore` keeps it deliberately), so an
unlisted package runs stale host output instead of failing to build.

Enforced, not hand-maintained:
`tools/__tests__/dockerfile-shared-package-completeness.test.mjs` derives the
expected set from each `apps/*/package.json` and fails on any Dockerfile that
omits one; `shared-package-build-order.test.mjs` checks the order. Both run
under `npm run knowledge:test`. Runbook:
[add-a-shared-package-to-a-service](../skills/add-a-shared-package-to-a-service.md).

Stale when: a Dockerfile builds shared packages through something other than
`npm run build` (the matcher would then need updating), or `.dockerignore`
stops copying `packages/*/dist`.

## CI when adding a new package

No CI file is hand-edited for a new `packages/<name>` workspace: the affected
matrix and the shared-package build order are derived from the npm workspaces
and each `package.json` (`tools/affected/index.mjs` `ci-matrix` and
`shared-build`). The footgun now is a consumer that uses the package without
declaring it as a dependency — then neither the build order nor the matrix
sees the edge. See [stack-and-toolchain.md](stack-and-toolchain.md#ci).

## Never do

- Reintroduce a per-service `jwt.utility.ts` / `http-client.utility.ts` /
  `crypto.utility.ts` after dedup.
- Add a cross-service type/value/function to a single service instead of the
  right shared package.
- Create a cycle between shared packages.

`@claw/shared-utilities` also owns the model context-window table (`model-context-window.constants.ts`): a row is added only for a model whose window the repo states. A model with no row is not a failure: Threads assumes 32,768 tokens and still checks the prompt (ADR-173).

`@claw/shared-entitlements` also owns the PAYG meter's Threads budget-call verdict (`payg-thread-call-verdict.ts`): a reserve returns one of RESERVED, ALREADY_RESERVED, ALREADY_FINALIZED, ALREADY_RELEASED, CAP_EXCEEDED, BUDGET_CLOSED or BUDGET_NOT_FOUND, so a retried request id is idempotent and an exhausted cap is told apart from a transient failure (ADR-159 addendum).

The PAYG error code set in `@claw/shared-types` (`billing-error-code.enum.ts`, `payg-credit.type.ts`) now also carries `PAYG_CAP_TOO_LOW` (a Threads spend cap smaller than a call's hold) and `PAYG_MODEL_UNPRICED` (a model with no price row): `@claw/shared-entitlements` returns them from the budget-call verdict so a caller can tell them from `PAYG_CREDIT_EXHAUSTED` (an empty wallet).

The same set also carries `PLAN_CALL_LIMIT_EXCEEDED` (ADR-197): one platform-paid request is larger than the plan allows for a single call. It is a 402 with no figure, and the remedy is a shorter prompt or a cheaper model, never a top-up.

`@claw/shared-types` gained `CreditFallbackMode` (ASK, FALLBACK, STOP; ASK added 2026-12-12; `credit-fallback-mode.enum.ts`) and `PaygSurface.TRANSCRIPTION_READ` (the billed audio/video read in file-service, ADR-216). `@claw/shared-entitlements` `UserEntitlements` carries an optional `creditFallbackMode` (absent reads as FALLBACK) and an optional `paygWallet` (the AUTO credit guard's two figures), which chat-service reads lazily after the first credit refusal (ADR-161 amendment 2026-11-02).

`@claw/shared-types` gained `PaygSurface.LIVE_ENHANCE` (2026-11-29): the token-priced model call behind Live "Enhance", kept apart from the fixed-price `LIVE_INTELLIGENCE`. Every consumer that lists surfaces (the frontend usage labels, 13 locales) names it.

`@claw/shared-types` `CreditLedgerKind` gained `BUDGET_REFUND` (2026-12-18, ADR-311): the unused part of a bought Deep research budget returned to the wallet, so the ledger no longer shows it as `PROVIDER_FAILURE_REFUND`. Writer: auth-service (credit refund and its enum mapping, migration `20261218140000_credit_ledger_budget_refund`); reader: the frontend wallet ledger label in 13 locales.

`@claw/shared-types` lost `EventPattern.RESEARCH_DEEP_JOB_FINISHED` and `DeepResearchJobFinishedPayload` again (2026-12-17): the event had a publisher and no consumer, so a job's end is one `audit.event` line now. `@claw/shared-types` gained the Deep research contracts (2026-12-17): the enums in `enums/deep-research.enum.ts` (job size, billing, origin, stage, admission outcome and reason, settlement, source type, read route, ownership label), the wire types in `types/deep-research.type.ts` (admission, settlement, allowance, the evidence a report is written from, the report write-back) and the two event payloads in `events/deep-research-events.types.ts` with `EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY` and `RESEARCH_DEEP_JOB_FINISHED` (ids and counters only). `@claw/shared-entitlements` plan limits gained the optional `deepResearchJobsPerMonth` (`null` = no cap, `0` = none) and `deepResearchJobSize`. Consumers: auth-service (admission and count), research-service (jobs), chat-service (report writing), the frontend.

`@claw/shared-types` gained the Highlight Studio contracts (2026-11-29): 24 `highlight-*.enum.ts` enums plus `HighlightModelApiStyle`; the wire types in `types/highlight-{policy,job,clip,publication,youtube,config,admin,stream}.type.ts` (REST requests and responses, the versioned policy shape, the SSE frames; money is integer micro-USD, offsets integer milliseconds); the event payloads in `events/highlight-events.types.ts` with `EventPattern.HIGHLIGHT_JOB_FINISHED` and `HIGHLIGHT_PUBLICATION_FINISHED`; `PaygSurface.HIGHLIGHT_STUDIO` (fixed price) and `HIGHLIGHT_MODELS` (token priced); the `Permission` members `HIGHLIGHTS_USE` and `ADMIN_HIGHLIGHTS_MANAGE`; and the notification kinds `HIGHLIGHTS_READY`, `HIGHLIGHTS_FAILED`, `YOUTUBE_REAUTH_REQUIRED` with `HighlightNotificationParams` (`{ readyCount }`, counts only). Consumers: live-service (all of it), auth-service (permissions, notification kinds, email copy), the frontend (types, nav gate, the usage and notification texts in 13 locales). Every consumer that lists surfaces or notification kinds names the new members; the PAYG exhaustiveness tool test (`tools/__tests__/payg-surface-exhaustiveness.test.mjs`) carries a named, temporary exemption for the two surfaces until the billing package adds their producers. Live-service keeps the contract ports, tokens, schemas and constants inside `apps/claw-live-service/src/modules/highlights/contracts/`: they are service-internal (frozen for the later packages, no cross-service use) and are not shared packages.

`@claw/shared-types` (2026-12-05): `highlight-youtube.type.ts` gained the response shape of the own-channel live
streams list (ADR-260), read by live-service and the frontend picker.

`@claw/shared-utilities` (2026-11-29, frontend slow-text track, unrelated to Highlight Studio): the `generation-request/` handover and greeting scans are now single-pass (`writing-handover.utility.ts`, `request-prefix.utility.ts`, the `WritingHandover` type) with the same matches as the patterns they replace; no new package edge. Services bake the package `dist`, so routing-service and chat-service pick it up on their next image rebuild.

- **shared-types events (2026-11-22):** `TurnIntentKind`, `TurnIntentSource`, `TurnIntentPayload` and `MessageRoutedPayload.turnIntent` (ADR-221). File-service and workspace/agent payloads live in `file-event-payloads.type.ts` and `workspace-agent-event-payloads.type.ts`, re-exported from `event-payloads.type.ts` (size budget); import paths are unchanged.

`@claw/shared-rabbitmq` gained `RabbitMQService.stopConsuming()` and `DeferDeliveryError` (2026-12-24, ADR-326). A service that must finish or hand back its running work on SIGTERM calls `stopConsuming()` first: no new delivery arrives, and a handler that fails from then on leaves its message unacked, so the broker gives it to another consumer when the connection closes. A handler that throws `DeferDeliveryError` returns its message to the queue at once, with no retry counted and no dead letter. Only chat-service uses them.

`@claw/shared-utilities` also owns `media-price-connector` (2026-12-24): the one mapping from a media provider name (`VIDEO_*`, `IMAGE_*`, `AUDIO_*`) to the connector whose price and plan rules apply. `@claw/shared-entitlements` plan payloads carry `maxInputTokensPerCall` (`null` means no limit).

## Trial refusal (2026-12-25)

`@claw/shared-entitlements` `findTrialRefusal` is the one read that says an account's trial is over or was never
granted (the enforced entitlements read chat uses); a service decides what an unreachable account service means.
`@claw/shared-types` `FileTranscribeFailureReasonCode` gained `PLAN_TRIAL_EXPIRED` for the upload transcription job.

`findTrialRefusal(entitlements, userId, { creditPays: true })` passes an ended trial with bought credit; only for calls held at the reserve.
`@claw/shared-constants` `RESEARCH_UNPRICED_MODEL` is the ledger model name of a search vendor with no stored
price; research-service sends it and auth-service refuses it past the monthly money limit.

## Deep research answers carry no fee field (2026-12-30)

`@claw/shared-types` budget terms are the range only: no `marginBps`, and no type for a customer answer carries the
per-job cost cap (ADR-311).

## Hidden plan models (2026-12-30)

`@claw/shared-entitlements` owns the check (`isModelHiddenByPlan`, `planModelKey`, the same spelling as
`modelMatchKey`); `isModelAllowedForUsage` applies it first for every non-admin (ADR-350).

`shared-types` deep research (2026-12-30): the report writer's progress and hand-over fields changed with the
always-deliver-a-report fix ([record](../docs/changes/2026-12-30-deep-research-must-report.md)).

`shared-types` deep research (2026-12-30): the evidence coverage carries `languageOutcomes`, one outcome per searched
language ([record](../docs/changes/2026-12-30-deep-research-evidence-hygiene.md)).

`@claw/shared-entitlements` (2026-12-30): the plan gained the optional `isDefault`, read by research-service.

`shared-types` deep research (2026-12-30): an evidence source gained the optional `sameOriginAs`, computed by
research-service and written into the writer's prompt by chat-service, never taken from web text.

`shared-types` deep research pricing (2026-12-30): the settle cause, line facts, price lines and money view types used
between auth-service and research-service, for a price rule no release runs yet.

Hidden and opened models (2026-12-30): a cost class is asked with `isCostClassOpen`, never `allowedCostClasses.includes`:
it also reads `creditUnlockedModels`, the models bought credit opens. `ALL_MODELS_HIDDEN_KEY` (`*`,
`@claw/shared-constants`) hides every model when prices are unknown.

`@claw/shared-utilities` (2026-12-30): owns the prompt-injection detector (`detectPromptInjection`), used by
research-service and chat-service. It folds runs of space, so padding cannot separate the words of an instruction.

`@claw/shared-entitlements`: access checks honour bought credit only with `honourBoughtCredit: true` (ADR-350).

`@claw/shared-types`: the deep research contracts carry the quoted options and their caps; none is offered yet.

`@claw/shared-types`: the deep research contracts carry the pause and top-up shapes (2026-12-31); nothing is switched on.

`@claw/shared-types`: the deep research contracts gained the owner-stop end and the smallest top-up shapes (2026-12-31); still switched off.
