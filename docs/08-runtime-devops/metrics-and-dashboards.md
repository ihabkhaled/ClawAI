# Metrics: what is collected, and how to look at it

Decision and rationale: [ADR-113](../13-adr/adr-113-prometheus-for-operational-metrics.md).
Logs are a different pipeline: [ADR-101](../13-adr/adr-101-every-container-log-in-one-store.md)
and [log-aggregation-setup](log-aggregation-setup.md).

## The shape of it

```
health-service  ──checks 22 services──►  /api/v1/metrics  ◄──scrape every 15s──  prometheus
      ▲                                    (cached 14 s)                          (30-day TSDB,
      └── the same fan-out /api/v1/health answers                                  internal only)
```

- **Prometheus is not reachable from outside.** No published port, no nginx
  route. It has no login of its own, and it holds the platform's operational
  history.
- **The exporter measures nothing extra.** It renders the health fan-out that
  already exists, from a snapshot cached just under the scrape interval, so
  scraping cannot turn one request into 17 outbound calls every 15 seconds.

## What is collected

| Metric                        | Type  | Labels    | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ----- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claw_service_up`             | gauge | `service` | 1 when the service answered its health check, 0 when it did not. Also `service="clamav"`: clamd as reported by file-service; `service="highlight-clamav"` and `"highlight-clamav-signatures"` (signatures at most 2 days old): the isolated upload scanner, read by live-service from the row the highlight worker writes (nothing connects to the scanner); `service="highlight-worker"`, `"video-downloader"` (both reported by live-service) and `"research-browser"` (by research-service); and `service="crawl4ai"`/`"flaresolverr"`/`"firecrawl"`: scraper sidecars as reported by research-service — only while enabled (`DEPENDENCY_PROBES`) |
| `claw_service_response_ms`    | gauge | `service` | How long that answer took. Absent while a service is down                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `claw_services_total`         | gauge | —         | How many services are checked (17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `claw_services_up`            | gauge | —         | How many answered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `claw_health_snapshot_age_ms` | gauge | —         | Age of the snapshot this scrape was served from. Near the scrape interval is normal; growing means the exporter is not refreshing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**A health metric carries `service` and nothing else** (the media metrics
below bound theirs differently). The renderer throws on any other label: metrics live for a month and are read by anyone with the
dashboard, so no user id, email, thread id or token may reach them
([rules/19](../../rules/19-logging-observability-and-redaction.md)).

## Looking at it

From the host, without exposing anything:

```bash
# What the exporter currently says
docker exec claw-health-service sh -c \
  'wget --no-check-certificate -qO- https://localhost:4009/api/v1/metrics'

# Is Prometheus actually scraping it?
docker exec claw-prometheus sh -c \
  'wget -qO- "http://localhost:9090/api/v1/targets?state=active"'

# How many services are up right now
docker exec claw-prometheus sh -c \
  'wget -qO- "http://localhost:9090/api/v1/query?query=claw_services_up"'

# Which one is down
docker exec claw-prometheus sh -c \
  'wget -qO- "http://localhost:9090/api/v1/query?query=claw_service_up==0"'
```

## Looking at it in Grafana

Grafana is served at `/grafana/` on the app's own host, behind the admin
session — no second login, no Grafana password anywhere
([ADR-115](../13-adr/adr-115-grafana-behind-the-admin-session.md)). An admin
opens it from the "Open Grafana" button on `/observability`, which mints a
15-minute cookie (`POST /api/v1/auth/grafana-access`) before opening the tab.
The cookie dies with the session: signing out, or an admin revoking the
session, closes Grafana on its next request.

nginx asks auth-service on every request (`auth_request`), and always
overwrites the identity header Grafana trusts — a browser cannot set it
itself. Grafana is never published; the cookie is the only way in.

Dashboards and the datasource are code, not UI state:

- `infra/grafana/provisioning/datasources/prometheus.yml` — the one
  datasource, the platform's own Prometheus, over the internal network.
- `infra/grafana/provisioning/dashboards/claw.yml` +
  `infra/grafana/dashboards/*.json` — every file here loads into the "ClawAI"
  folder and cannot be edited from the UI. See
  [`skills/add-a-grafana-dashboard.md`](../../skills/add-a-grafana-dashboard.md).
- `infra/grafana/grafana.ini` — bind-mounted; a change needs a **recreate**,
  the same trap as `prometheus.yml` and nginx's config.

The in-app status page is a separate batch (B3); see
[observability-plan](../implementation/observability-plan.md).

## Reading it back: the status page (B3)

health-service reads these series back for the admin-only service-status
section of `/observability` (`GET /api/v1/health/status`): two range queries
over 30 days at a 5-minute step, cached for a minute, turned into per-component
uptime and incidents. The browser never talks to Prometheus. Details:
[service-guide-health](../04-backend/service-guide-health.md) § Status page ·
[runbook-status-page-degraded](../11-runbooks/runbook-status-page-degraded.md).

## Media metrics: each media service exports its own (pack §67, 2026-09-26)

chat-service, file-service and image-service each serve `GET /api/v1/metrics`
from an in-process registry (`MetricsRegistry` in `@claw/shared-utilities`,
no library). Internal only: nginx has no `/api/v1/metrics` location, so the
path falls to the frontend; the route is `@Public()` because Prometheus has no
JWT. Prometheus scrapes them as `claw-chat-media` (DNS discovery — one target
per chat replica, 4 in prod), `claw-file-media` and `claw-image-media`.
Counters reset on a restart; always read them through `rate()` / `increase()`.

**Labels are bounded by construction.** Each label declares its allowed values
(an enum, or a fixed provider list); any other value is recorded as `other`,
and keys a metric did not declare are never read. A user id, file id, message
id, prompt or free-text model name cannot become a series.

| Metric                                                                    | Type                | Labels                                                                                                                                      | Where it is recorded                                                                             |
| ------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `claw_file_transcription_attempts_total`                                  | counter             | `provider` (gemini, openai), `outcome` (success, empty, refused, rate_limited, failed, cancelled)                                           | `TranscriptionManager.tryCandidate`, per provider call                                           |
| `claw_file_transcription_job_duration_seconds`                            | histogram           | `source` (upload, video_audio), `status` (completed, refused, failed, cancelled)                                                            | one job, every call and retry                                                                    |
| `claw_file_video_processing_total` / `_duration_seconds`                  | counter / histogram | `outcome` (completed, no_speech, no_audio, transcription_failed, failed, cancelled)                                                         | `VideoProcessingManager.process`, before the single write                                        |
| `claw_file_media_queue_wait_seconds`                                      | histogram           | `job` (transcription, video)                                                                                                                | consumer start minus the event's `timestamp`                                                     |
| `claw_chat_attachment_delivery_total`                                     | counter             | `mode` (every `FileDeliveryMode`)                                                                                                           | `AttachmentDeliveryManager.plan`, per decision; plus one `derived_image_text` per helper upgrade |
| `claw_chat_vision_helper_calls_total`                                     | counter             | `outcome` (`VisionHelperOutcome`)                                                                                                           | `VisionHelperManager.finish`, per attempt                                                        |
| `claw_chat_tts_segment_attempts_total`                                    | counter             | `provider` (gemini, openai), `outcome` (`SpeechAttemptOutcome`, incl. rate_limited, refused)                                                | `SpeechSynthesisManager`, per attempt                                                            |
| `claw_chat_tts_first_segment_seconds`                                     | histogram           | `provider`                                                                                                                                  | job start → segment 1 stored                                                                     |
| `claw_chat_tts_jobs_total` / `claw_chat_tts_job_duration_seconds`         | counter / histogram | `status` (`SpeechJobStatus`)                                                                                                                | `SpeechJobManager.run`, when the job ends                                                        |
| `claw_image_generations_total` / `claw_image_generation_duration_seconds` | counter / histogram | `provider` (image_openai, image_gemini, image_grok, image_local, image_local_comfyui), `outcome` (completed, failed, cancelled, superseded) | `ImageGenerationService.processJob`, per attempt                                                 |
| `claw_chat_old_engine_agent_turns_total`                                  | counter             | `surface` (VSCODE, CLI, UNKNOWN, WEB), `client_version`                                                                                     | `OldEngineUseService`: a coding-agent send, regenerate or edit on the old chat engine            |
| `claw_chat_old_engine_agent_compare_total`                                | counter             | `surface`, `client_version`                                                                                                                 | `OldEngineUseService`: a coding-agent comparison (`/chat-messages/parallel`)                     |

**Who still uses the old chat engine (owner decision, 2026-12-24).** Before: nothing told the web app and
the coding agent apart on `POST /chat-messages`, so nobody could prove the agent had left the old engine.
After: a request is counted when the signed app claim is VSCODE or CLI, or the thread is a coding-agent thread
(sign-ins that named no app). The web app on its own threads is not counted. `client_version` is read from the
`x-claw-client-version` header; released clients send none and read `unreported`; a value that is not a version,
or the 41st different one on a replica, reads `other`. Each use also writes one log line,
`old-engine-use event=... surface=... client_version=...`, with nothing about the user. The counters start at 0
on every restart, so judge "no use" over time: `sum by (surface, client_version) (increase(claw_chat_old_engine_agent_turns_total[30d]))`.
`node tools/old-engine-entries.mjs` lists every server-side way into that engine, and its test fails on a new one.

`omitted_no_vision` counts the plan's decision for a blind lane BEFORE the
helper; `derived_image_text` counts the helper's upgrades of it. `superseded`
is an AUTO image attempt that failed and handed the job to the next provider.

Dashboard: `infra/grafana/dashboards/claw-multimodal.json` ("ClawAI —
Multimodal"). Useful queries:

```promql
# Transcription failure share over the last hour, per provider
sum by (provider) (increase(claw_file_transcription_attempts_total{outcome!="success"}[1h]))
  / sum by (provider) (increase(claw_file_transcription_attempts_total[1h]))

# Read-aloud time to first audio, p95, all chat replicas
histogram_quantile(0.95, sum by (le) (rate(claw_chat_tts_first_segment_seconds_bucket[15m])))

# How often a blind lane got no helper description
sum(increase(claw_chat_attachment_delivery_total{mode="omitted_no_vision"}[1d]))
  - sum(increase(claw_chat_attachment_delivery_total{mode="derived_image_text"}[1d]))

# Media queue backlog signal
histogram_quantile(0.95, sum by (le, job) (rate(claw_file_media_queue_wait_seconds_bucket[15m])))
```

Adding one: [`skills/add-a-service-metric.md`](../../skills/add-a-service-metric.md).

## Alert rules: the virus scanner (ADR-268 addendum, 2026-12-12)

`prometheus.yml` has `rule_files: /etc/prometheus/rules/*.yml`; both compose files mount `infra/prometheus/rules` read only (a change
recreates the container through `CONFIG_DIR_SERVICES`). `infra/prometheus/rules/scanner.rules.yml` holds three alerts built on `claw_service_up`
(`clamav`, `highlight-clamav`, `highlight-clamav-signatures`) and the new `claw_file_antivirus_scans_total{outcome}` from
file-service. They are evaluated and shown on `/alerts`; nothing is sent from Prometheus (no Alertmanager). Their `for:` is never
shorter than health-service's mail debounce (a test ties them). Rule unit tests: `promtool test rules
infra/prometheus/rule-tests/scanner.rules.test.yml`, run by `tools/__tests__/scanner-alert-rules.test.mjs`. A new rule file goes in the
rules directory and a test next to it in `rule-tests/`.

## Users and requests by app (ADR-238, 2026-11-30)

auth-service serves `GET /api/v1/metrics` (internal only, no nginx route), scraped as `claw-auth-clients` by DNS
discovery.

| Metric                           | Type    | Labels                               | Read it as                                                             |
| -------------------------------- | ------- | ------------------------------------ | ---------------------------------------------------------------------- |
| `claw_auth_online_users`         | gauge   | `client` (web, vscode, cli, unknown) | `max by (client) (...)`: read from the database, same on every replica |
| `claw_auth_model_requests_total` | counter | `client` (web, vscode, cli, unknown) | `sum by (client) (rate(...))`: model calls recorded on the quota meter |

No user, session or model label. No Grafana panel was added.

### Settings registry (ADR-295 addendum, 2026-12-12)

Same scrape. Written by `TunableSettingsMetricsExporter`; labels are a registry key, its danger level or the table fingerprint, never a value.
Counters are per replica: `sum` them. Rules: `infra/prometheus/rules/settings.rules.yml` (tests in `rule-tests/settings.rules.test.yml`).

| Metric (`claw_auth_settings_` prefix)                           | Type    | Labels          | Read it as                                                                          |
| --------------------------------------------------------------- | ------- | --------------- | ----------------------------------------------------------------------------------- |
| `invalid_total`                                                 | counter | `key`           | times a stored value was refused (every key present, zero filled)                   |
| `invalid_keys`                                                  | gauge   |                 | settings invalid right now; `ClawSettingsInvalidValue` fires above 0 for 5 m        |
| `load_failures_total`                                           | counter |                 | failed table loads; `ClawSettingsLoadFailing`                                       |
| `stale_seconds`                                                 | gauge   |                 | seconds since the last good load while loads fail; alert above 300                  |
| `changes_total`                                                 | counter | `key`, `danger` | admin updates and resets; `ClawSettingsDangerousKeyChanged` on `danger="dangerous"` |
| `loaded_info`                                                   | gauge   | `fingerprint`   | always 1; two fingerprints for 15 m means replicas disagree                         |
| `loaded_rows`, `loaded_max_version`, `loaded_timestamp_seconds` | gauge   |                 | size, highest row version and time of the last good load                            |

## Research: providers, page reading, depth and spend (ADR-248, 2026-12-01)

research-service serves `GET /api/v1/metrics` (internal only, no nginx route), scraped as `claw-research`. Dashboard:
`infra/grafana/dashboards/claw-research.json` ("ClawAI — Research"). Labels are bounded enums; per-user and
per-Thread cost is on the app's `/research/governance` page, never in a metric.

| Metric (`claw_research_` prefix)  | Type      | Labels                                                                                           |
| --------------------------------- | --------- | ------------------------------------------------------------------------------------------------ |
| `search_provider_calls_total`     | counter   | `provider`, `outcome`                                                                            |
| `search_provider_latency_seconds` | histogram | `provider`                                                                                       |
| `platform_calls_total`            | counter   | `api`, `outcome`                                                                                 |
| `page_fetches_total`              | counter   | `outcome`, `strategy`                                                                            |
| `page_fetch_duration_seconds`     | histogram | `strategy`                                                                                       |
| `runs_total`                      | counter   | `workflow`, `outcome`, `depth`                                                                   |
| `run_duration_seconds`            | histogram | `depth`                                                                                          |
| `deep_pages_total`                | counter   | `outcome` (ok, failed): K1                                                                       |
| `deep_searches_total`             | counter   | `outcome` (ok, failed): K2                                                                       |
| `deep_jobs_total`                 | counter   | `outcome`: K3 (counted once per ended job in `DeepJobEndManager.ended`, whichever path ended it) |
| `depth_limited_total`             | counter   | `reason`                                                                                         |
| `units_total`                     | counter   | `kind` (delivered calls)                                                                         |
| `estimated_cost_micro_usd_total`  | counter   | `kind` (0 until prices are set)                                                                  |

`prometheus.yml` changed, so recreate `prometheus` on deploy (`scripts/deploy-prod.sh` already does for that
directory).

## Changing the configuration

`infra/prometheus/prometheus.yml` is **bind-mounted as a single file**, so a
restart keeps the old inode and silently serves the old config — the same trap
nginx has ([runbook-nginx-stale-config](../11-runbooks/runbook-nginx-stale-config.md)).

- In production, `scripts/deploy-prod.sh` handles it: `infra/prometheus` is
  mapped to the `prometheus` container in `CONFIG_DIR_SERVICES`, and the
  container is force-recreated.
- Locally: `./scripts/claw.sh service:recreate prometheus`.
  `service:rebuild` does **not** apply — there is no build context; it is a
  published image.

## Retention, and what it costs

30 days, set with `--storage.tsdb.retention.time=30d` in the compose file, the
same window as the log TTL so an incident can be read across both. A test
fails if they drift apart.

45 series at a 15-second scrape for 30 days is roughly 8 million samples —
under 1 GB with index and WAL. Prometheus's own metrics are the larger half,
which is why it scrapes itself once a minute rather than every 15 seconds.

**There is no backup of the TSDB**, on purpose: metrics are derived data with
a 30-day life, so losing them costs history, not correctness. Recorded in
[technical-debt](../14-risk-debt/technical-debt.md).

### Settings registry: payment-service (ADR-297, 2026-12-12)

payment-service serves `GET /api/v1/metrics` since this change (internal only, no nginx route), scraped as `claw-payment-settings`
(`payment-service:4018`, one instance, static target). Same series as auth's registry with the `claw_payment_settings_` prefix and the same
label rules (a registry key, its danger level or the table fingerprint, never a value): `invalid_total{key}`, `invalid_keys`,
`load_failures_total`, `stale_seconds`, `changes_total{key,danger}`, `loaded_info{fingerprint}`, `loaded_rows`, `loaded_max_version`,
`loaded_timestamp_seconds`. Written by `TunableSettingsMetricsExporter`. Rules: `infra/prometheus/rules/payment-settings.rules.yml`
(`ClawPaymentSettingsInvalidValue`, `Stale`, `LoadFailing`, `DangerousKeyChanged`, `ReplicasDiverge`; tests in
`rule-tests/payment-settings.rules.test.yml`, `promtool test rules`). A change to `payment.checkoutSessionTtlMs` fires the dangerous-key alert.

### Settings registry: threads, thread-generation, file and research (ADR-295 addendum, ADR-300, 2026-12-12)

Nine more services write the same settings series through the shared `TunableSettingsMetricsExporter`
(`packages/shared-settings-nest`). Series, labels (a registry key, its danger level or the table fingerprint, never a value) and the five
registry alerts match the payment section above; only the prefix, the scrape job and the alert names differ. All are internal only
(no nginx route for `/api/v1/metrics`) and each runs one instance, so the rules do not aggregate over replicas.

| Service                                    | Scrape job                      | Series prefix              | Rule file (tests in `rule-tests/`, same name with `.test.yml`) | Alert names (`Claw<Name>Settings...`)                                                               |
| ------------------------------------------ | ------------------------------- | -------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| threads-service (`threads-service:4019`)   | `claw-threads-settings`         | `claw_threads_settings_`   | `infra/prometheus/rules/threads-settings.rules.yml`            | `ClawThreadsSettingsInvalidValue`, `Stale`, `LoadFailing`, `DangerousKeyChanged`, `ReplicasDiverge` |
| thread-generation-service (`:4020`)        | `claw-threadgen-settings`       | `claw_threadgen_settings_` | `infra/prometheus/rules/thread-generation-settings.rules.yml`  | `ClawThreadGenSettings...` (same five) and `ClawThreadGenClaimsDeferredSustained`                   |
| live-service (`:4022`)                     | `claw-live-settings`            | `claw_live_settings_`      | `infra/prometheus/rules/live-settings.rules.yml`               | `ClawLiveSettings...` (same five)                                                                   |
| workspace-service (`:4014`)                | `claw-workspace-settings`       | `claw_workspace_settings_` | `infra/prometheus/rules/workspace-settings.rules.yml`          | `ClawWorkspaceSettings...` (same five)                                                              |
| connector-service (`:4003`)                | `claw-connector-settings`       | `claw_connector_settings_` | `infra/prometheus/rules/connector-settings.rules.yml`          | `ClawConnectorSettings...` (same five)                                                              |
| incident-service (`:4024`, optional)       | `claw-incident`                 | `claw_incident_settings_`  | `infra/prometheus/rules/incident-settings.rules.yml`           | `ClawIncidentSettings...` (same five)                                                               |
| file-generation-service (`:4013`)          | `claw-file-generation-settings` | `claw_filegen_settings_`   | `infra/prometheus/rules/file-generation-settings.rules.yml`    | `ClawFileGenSettings...` (same five)                                                                |
| file-service (`file-service:4006`)         | `claw-file-media` (existing)    | `claw_file_settings_`      | `infra/prometheus/rules/file-settings.rules.yml`               | `ClawFileSettings...` (same five) and `ClawFileChunkedUploadSessionCapHit`                          |
| research-service (`research-service:4016`) | `claw-research` (existing)      | `claw_research_settings_`  | `infra/prometheus/rules/research-settings.rules.yml`           | `ClawResearchSettings...` (same five)                                                               |

- **No duplicate scrape.** file-service and research-service already had a job (`claw-file-media`, `claw-research`); their settings series join
  the same page (`registerSection`), so a second job would double every series. The series names carry the service prefix, so a rule never reads
  another service's table.
- **incident-service** also counts its intake (`claw_incident_<name>_total`) on the same page. Prometheus finds it by DNS name, so a
  production host that leaves it switched off has no target, not a failing one.
- **`claw_threadgen_claim_deferred_total`** (counter, no label, declared at 0): claims the worker declined because the job's owner already runs
  `thread-generation.ownerMaxRunning` jobs. A deferral is delay, never loss: the job stays QUEUED and the recovery sweep re-publishes it after
  the 30 s dispatch lease. `ClawThreadGenClaimsDeferredSustained` fires when `sum(rate(...[15m])) * 60 > 5` holds for 30 minutes. One job parked
  behind a running one adds about 2 a minute, so the threshold needs roughly three jobs parked at all times for half an hour: the cap is too low
  for the load, or a worker slot never frees.
- **`claw_file_chunked_upload_refusals_total{reason}`** (counter): chunked uploads refused at init. `ClawFileChunkedUploadSessionCapHit` fires when
  `reason="too_many_sessions"` exceeds 30 in 30 minutes for 10 minutes: a client leaking sessions, someone probing the cap, or an admin who
  tightened `file.chunkedUploadMaxOpenSessionsPerUser` below real use. The series has no user label (rules/19); the log line names the user.
- **Dangerous keys today:** `thread-generation.ownerMaxRunning` and `research.sourceRetentionDays`. threads and file have none yet; their
  `DangerousKeyChanged` rules are armed for the first one.
- Verified with `promtool check rules` and `promtool test rules` (image `prom/prometheus:v3.5.5`, entrypoint `promtool`).
  `prometheus.yml` changed, so recreate `prometheus` on deploy (`scripts/deploy-prod.sh` already does for that directory).

## Deep research: gauges, alerts and the dashboard (2026-12-17, slice dr-dashboard)

The research **worker** has no HTTP server, so anything it counts in memory is never scraped. The research-service **API** therefore serves
database-backed gauges on the same `claw-research` scrape (`DeepGaugesService`; one cheap read at most every 30 s, last snapshot served in between,
`claw_research_deep_gauges_ok` 0 when the read fails). A gauge with no data is left out of the scrape, so a ratio alert can never fire on silence.
Names are declared in `apps/claw-research-service/src/modules/deep-research/constants/deep-gauges.constants.ts`.

| Gauge                                                                                                                                  | Meaning                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `claw_research_deep_jobs_waiting`, `_running`, `_writing`                                                                              | Live jobs by state                                                          |
| `claw_research_deep_oldest_queued_seconds`                                                                                             | Wait of the oldest queued job                                               |
| `claw_research_deep_oldest_due_seconds`                                                                                                | A RUNNING job due again with no live lease (worker died or stopped ticking) |
| `claw_research_deep_oldest_unsettled_seconds`                                                                                          | Oldest ended job still owing auth-service its count and price               |
| `claw_research_deep_jobs_unknown_price_rule`                                                                                           | Unsettled jobs that wait for an image that runs their price rule            |
| `claw_research_search_providers_out_of_credit`                                                                                         | Provider rows a vendor reported out of credit                               |
| `claw_research_database_size_bytes`                                                                                                    | Size of the research database                                               |
| `claw_research_deep_k1_page_success_ratio_7d`, `_k2_search_`, `_k3_job_`; `_pages_attempted_7d`, `_searches_sent_7d`, `_jobs_ended_7d` | K1-K3 over 7 days and the volumes behind them                               |
| `claw_research_deep_jobs_stuck`, `_overspent`, `_under_success_line`, `_refunded_our_fault`                                            | Single jobs worth a look, at the `research.deepAlerts.*` settings           |

K3 (jobs that delivered a report over jobs that ended; a cancel is the user's act and is left out) is proved two ways that must agree: the
`claw_research_deep_k3_job_success_ratio_7d` gauge counts the saved job rows (`endedShares`, `deep-dashboard.utility.ts`), and the
`deep_jobs_total{outcome}` counter is incremented once per ended job in `DeepJobEndManager.ended`, which every end path calls (before
2026-12-17 it was incremented only by the direct finalize path, so a job that went through the report hand-over was never counted).
Tests: `deep-job-back-pressure.spec.ts` (K3 counts once, a late report is not recounted), `deep-gauges.spec.ts`.

The four single-job alerts (stuck, overspent, under the success line, refunded for our fault) and who is mailed:
[Deep research alerts](../11-runbooks/runbook-deep-research-alerts.md).

Rules: `infra/prometheus/rules/deep-research.rules.yml`, thirteen alerts (K1 below 85%, K2 below 90%, K3 below 99%, worker not ticking, queue backlog,
settlement stuck 15 min, vendor out of credit, database growth over 1 GiB a day, gauges failing, rollback waiting, and the four single-job ones above). Every alert has a promtool test that fires it on these real
names (`infra/prometheus/rule-tests/deep-research.rules.test.yml`, run with `promtool test rules`), and `tools/__tests__/deep-research-monitoring.test.mjs` checks
that every metric the rules and the dashboard name is declared in code and that every alert has a firing test. Dashboard:
`infra/grafana/dashboards/claw-deep-research.json` ("ClawAI - Deep research"). The per-user view is the admin page `/research/deep-dashboard`, never a metric.
`prometheus.yml` did not change; the rules directory is already mounted, so recreate `prometheus` on deploy as for any rule change.
