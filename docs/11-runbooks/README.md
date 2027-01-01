# Runbooks Index

> Operational runbooks for diagnosing and recovering ClawAI. Start with the
> **symptom → runbook** table, then drill into the categorized list.

## Symptom → runbook

| Symptom                                                                                                               | Start here                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Switch on or debug Highlight Studio's "upload to my YouTube" (Google keys, sign-in refused)                           | [runbook-youtube-upload-setup.md](runbook-youtube-upload-setup.md) → Google console steps, exact redirect address and scopes, where to paste the keys                                                                               |
| Switch on or debug Highlight Studio's TikTok posting (app keys, domain verification, audit)                           | [runbook-tiktok-publish-setup.md](runbook-tiktok-publish-setup.md) → developer portal steps, redirect address, scopes, unaudited limits, failure codes                                                                              |
| Switch on, tune or debug Highlight Studio's paid fetch for YouTube links our server is refused on (key, quality, cap) | [runbook-highlight-source-fetch.md](runbook-highlight-source-fetch.md) → turn on, read the counter, rotate the key, turn off, vendor reprices or disappears                                                                         |
| Set which models hear a Highlight Studio video and its clips (the two speech chains), or the language comes out wrong | [runbook-highlight-speech-chains.md](runbook-highlight-speech-chains.md) → set both chains with the model dropdown, check the model that heard each piece, roll back                                                                |
| A curated MCP server must be added or blocked, or a user's server waits for approval                                  | [runbook-plugin-admin.md](runbook-plugin-admin.md) → catalog curation screen, approval queue, rules, audit log                                                                                                                      |
| A platform shows "needs admin setup", or a user cannot connect GitHub, Google, Jira, Slack and the like               | [runbook-platform-app-setup.md](runbook-platform-app-setup.md) → which platforms need an app, the callback address, per-vendor steps, the test                                                                                      |
| A service won't start / crash-loops                                                                                   | [runbook-service-crash.md](runbook-service-crash.md) → check Docker logs, DB reachability, migrations                                                                                                                               |
| A service stops with `[migrate] FAILED`                                                                               | [runbook-prisma-8-migration.md](runbook-prisma-8-migration.md) → the refusal table: grant, old database, unfinished migration                                                                                                       |
| A deployed service crash-loops after a release (Nest cannot resolve dependencies)                                     | [runbook-prod-service-crash-loop.md](runbook-prod-service-crash-loop.md) → docker logs, module providers, compile spec                                                                                                              |
| Uploads rejected: `antivirus_scan … ECONNREFUSED …:3310`                                                              | [runbook-clamav-unreachable.md](runbook-clamav-unreachable.md) → clamd died (OOM) inside a still-running container; restart, watchdog prevents recurrence                                                                           |
| Converting, editing, trimming or zipping a file from chat fails or waits; status page: File conversion worker Down    | [runbook-convert-worker.md](runbook-convert-worker.md) → health, the code on the failed card, busy or stuck jobs, limits, switches, first deploy, rollback                                                                          |
| Model lists fail after connector-service went back to an older image (`not found in enum 'ModelKind'`)                | [runbook-model-kinds-rollback.md](runbook-model-kinds-rollback.md) → one SQL file, nothing is lost                                                                                                                                  |
| File queries fail after file-service went back to an older image (`not found in enum 'FilePurpose'`)                  | [runbook-web-picture-rollback.md](runbook-web-picture-rollback.md) → one SQL file, nothing is lost                                                                                                                                  |
| Deep research fails after auth or research went back to an older image (`not found in enum`)                          | [runbook-deep-research-storage-rollback.md](runbook-deep-research-storage-rollback.md) → one SQL file per service                                                                                                                   |
| Proving that every upload entry point refuses infected bytes and fails closed (after an upload or scanner change)     | [runbook-upload-scan-proof.md](runbook-upload-scan-proof.md) → `node --env-file=.env scripts/qa/upload-scan-proof.mjs --test-signature --internal`; local dev stack only, restores ClamAV                                           |
| Status page: "Web scraper: Crawl4AI/FlareSolverr/Firecrawl" Down; research degraded                                   | [runbook-scraper-sidecar-down.md](runbook-scraper-sidecar-down.md) → enabled row but container/profile not started, missing Crawl4AI token, or OOM                                                                                  |
| Server unreachable / CPU 100% / disk full after deploys                                                               | [runbook-server-overloaded-by-builds.md](runbook-server-overloaded-by-builds.md) → `docker system df`, `.deploy/history.log`; releases no longer rebuild every image (ADR-123)                                                      |
| Production disk above 20% used (the deployer logs a WARNING), or full of images and build cache                       | [runbook-production-disk-cleanup.md](runbook-production-disk-cleanup.md) → what the deployer removes after every deploy, the safe manual commands, what must never be run                                                           |
| The developer machine's disk is full or Docker Desktop keeps growing                                                  | [keep-the-developer-disk-clean.md](../../skills/keep-the-developer-disk-clean.md) -> `npm run disk:check`, safe cleanup, compaction                                                                                                 |
| A new API route 404s as HTML in production                                                                            | [runbook-nginx-stale-config.md](runbook-nginx-stale-config.md) → nginx is pinned to a stale config inode; recreate the container                                                                                                    |
| Turn the coding agent's incident intake on or off in production, or its deploy preflight fails                        | [runbook-incident-service.md](runbook-incident-service.md) → `.env` values, database, certificate, switch, verify, stop                                                                                                             |
| Turn on self-healing fix requests, run or review one, or stop a running one                                           | [runbook-self-healing.md](runbook-self-healing.md) → secret, test accounts, runner, review                                                                                                                                          |
| A deploy refuses to start: "the production .env ... is missing or has unusable values"                                | [add-a-service-to-production.md](add-a-service-to-production.md) → `scripts/ensure-prod-env.sh --check`, then append what is missing                                                                                                |
| The release run fails or warns that GitHub's runner cannot reach the server over SSH                                  | [runbook-deploy-ssh-unreachable.md](runbook-deploy-ssh-unreachable.md) → what retries by itself, what to check when both runners fail                                                                                               |
| Junk or a flood on the public (no-login) feedback form                                                                | [runbook-public-feedback-spam.md](runbook-public-feedback-spam.md) → honeypot, Redis + nginx limits, triage `source=PUBLIC`                                                                                                         |
| Users see "Too many attempts. Try again in N minutes." on sign-in / sign-up                                           | [runbook-auth-rate-limits.md](runbook-auth-rate-limits.md) → find the policy in the logs, raise a budget, or clear one hashed Redis key                                                                                             |
| A service fails on a symbol its source declares                                                                       | [runbook-stale-shared-package-dist.md](runbook-stale-shared-package-dist.md) → the container carries an image-baked `packages/*/dist`; rebuild the image                                                                            |
| Update Node, a build fails on the Node version guard, or you must prove the running Node version                      | [runbook-node-runtime-floor.md](runbook-node-runtime-floor.md) → `npm run node:bump -- x.y.z`, then `node tools/security/node-runtime-floor.mjs --running`                                                                          |
| Requests are slow / timing out                                                                                        | [runbook-high-latency.md](runbook-high-latency.md)                                                                                                                                                                                  |
| Status page shows Degraded / Down / no history                                                                        | [runbook-status-page-degraded.md](runbook-status-page-degraded.md) → map the component to its services, then read the raw fan-out or Prometheus                                                                                     |
| A database is corrupt / needs restore                                                                                 | [runbook-database-recovery.md](runbook-database-recovery.md)                                                                                                                                                                        |
| The AI "forgot" something earlier in the thread                                                                       | [context-loss-triage.md](context-loss-triage.md) → read the receipt's `conversation` block; it says what was sent and why the rest was not                                                                                          |
| A Thread generation failed or looks stuck                                                                             | [runbook-thread-generation-failed.md](runbook-thread-generation-failed.md) → read the attempt log (phase, class, healing steps)                                                                                                     |
| Routing picks the "wrong" model                                                                                       | [runbook-routing-misclassification.md](runbook-routing-misclassification.md)                                                                                                                                                        |
| A chat mode states web facts with no citations, or Consensus copies a fabricated lane                                 | [runbook-fabricated-web-facts.md](runbook-fabricated-web-facts.md) → check whether evidence reached the prompt, then whether grounding fired for that mode                                                                          |
| `ollama pull` / model download fails                                                                                  | [runbook-model-pull-failure.md](runbook-model-pull-failure.md)                                                                                                                                                                      |
| Picking an image model always fails                                                                                   | [runbook-image-generation-failure.md](runbook-image-generation-failure.md) → did chat-service redirect it to image-service at all; read `image_generations.error_code`, never the stored message                                    |
| A video job is stuck or failed                                                                                        | [runbook-video-generation-failure.md](runbook-video-generation-failure.md) → read the `video_generations` row and `docker logs claw-image-service`                                                                                  |
| A multi-scene video, voice, music or picture job is stuck, or a media vendor is down or has closed a model            | [runbook-media-job-stuck-or-vendor-down.md](runbook-media-job-stuck-or-vendor-down.md) → read `video_projects`/`video_shots`, find the money hold, what retries itself, the switch to turn off, restart vs rebuild, migration order |
| Open ports, SSH, fail2ban, crawlers, edge limits, store passwords (2026-11-27/28)                                     | [runbook-production-host-hardening.md](runbook-production-host-hardening.md)                                                                                                                                                        |
| TLS / cert / `Hostname doesn't match` errors                                                                          | [troubleshoot-tls.md](troubleshoot-tls.md)                                                                                                                                                                                          |
| Local frontier (llama.cpp) issues                                                                                     | [frontier-troubleshooting.md](frontier-troubleshooting.md) · [frontier-first-time-walkthrough.md](frontier-first-time-walkthrough.md)                                                                                               |
| A voice note is never transcribed / "transcription service is busy"                                                   | [runbook-voice-note-transcription-failed.md](runbook-voice-note-transcription-failed.md) → read the ranked walk in the file-service log; `kind=` names the cause                                                                    |
| An answer starts with the model's private notes ("Be concise.")                                                       | [rules/56](../../rules/56-model-reasoning-never-in-the-answer.md) → a reasoning channel reached `content`; GLM ends its reasoning with a bare `</think>`                                                                            |
| Chat says "every available AI provider failed"                                                                        | [runbook-provider-call-rejected.md](runbook-provider-call-rejected.md) → read the provider's own body; usually a dropped param or no credit                                                                                         |
| Provider connector: sync 500s but the test says OK                                                                    | [runbook-connector-model-sync-failure.md](runbook-connector-model-sync-failure.md) → the test toast lied; read `model_sync_runs.error_message`                                                                                      |
| Workspace connector sync failing                                                                                      | [runbook-workspace-automation.md](runbook-workspace-automation.md)                                                                                                                                                                  |
| Billing reconciliation is stuck                                                                                       | [runbook-billing-reconciliation.md](runbook-billing-reconciliation.md)                                                                                                                                                              |
| Localized prices are wrong, absurd or all USD                                                                         | [runbook-display-fx-outage.md](runbook-display-fx-outage.md)                                                                                                                                                                        |
| A billing sweep or delivery job failed                                                                                | [runbook-failed-billing-sweep.md](runbook-failed-billing-sweep.md)                                                                                                                                                                  |
| Credit paid for but never granted / nothing meters                                                                    | [runbook-payg-credit.md](runbook-payg-credit.md) → boot order, swallowed seed, empty price table; the log is not evidence                                                                                                           |
| A security watchdog alert arrived: did the attack succeed?                                                            | [runbook-watchdog-alert-triage.md](runbook-watchdog-alert-triage.md) → outcome, status, related events, ban; words in the [glossary](../04-backend/watchdog-glossary.md)                                                            |
| A watchdog alert says ATTACK SERVED, or an attack got content back                                                    | [runbook-watchdog-served-attack.md](runbook-watchdog-served-attack.md) → save the log, contain, find what left, rotate by file, confirm closed                                                                                      |
| An address must be blocked or unblocked now                                                                           | [runbook-watchdog-own-work-pass.md](runbook-watchdog-own-work-pass.md) → section 6, `scripts/watchdog/block-ip.mjs`                                                                                                                 |
| The watchdog alerts about, or blocks, our own deploy, backup or server work                                           | [runbook-watchdog-own-work-pass.md](runbook-watchdog-own-work-pass.md) → make and rotate keys, send a pass, server key, revoke                                                                                                      |
| Highlight Studio jobs stay queued, fail or stop, or the `highlight-worker` container is unhealthy                     | [runbook-highlight-worker.md](runbook-highlight-worker.md) → what runs where, diagnose, disk, deploy, rollback                                                                                                                      |
| Anything else                                                                                                         | [troubleshooting.md](troubleshooting.md) · [operational-runbooks.md](operational-runbooks.md)                                                                                                                                       |

> **Before any runbook**, do the standard triage from
> [../../skills/04-debug-toolkit.md](../../skills/04-debug-toolkit.md): Docker
> logs → DB query → API curl → RabbitMQ → nginx. Most incidents are diagnosed in
> that order. For build/compile failures, see
> [../08-runtime-devops/build-system.md §7](../08-runtime-devops/build-system.md#7-gotchas--troubleshooting).

## By category

### Core operations

- [operational-runbooks.md](operational-runbooks.md) — day-to-day ops
- [troubleshooting.md](troubleshooting.md) — general troubleshooting
- [runbook-service-crash.md](runbook-service-crash.md)
- [runbook-plugin-admin.md](runbook-plugin-admin.md) — curate the plugin catalog, approve or reject users' servers, rules, audit
- [runbook-platform-app-setup.md](runbook-platform-app-setup.md) — make the vendor app for a platform, the callback address, per-vendor steps, the test
- [runbook-platform-connections-go-live.md](runbook-platform-connections-go-live.md) — deploy platform connections, enter the OAuth apps, publish platforms, prove them in chat, turn everything off again
- [add-a-service-to-production.md](add-a-service-to-production.md) — a release adds a service with a database or secret
- [runbook-security-watchdog-setup.md](runbook-security-watchdog-setup.md) — stand up `claw-security-watchdog` fresh: Mongo credentials, env vars, the offsite archive, the external heartbeat watcher
- [runbook-watchdog-alert-triage.md](runbook-watchdog-alert-triage.md) — "I got an alert, did it succeed?" ([glossary](../04-backend/watchdog-glossary.md), [FAQ](../04-backend/watchdog-faq.md))
- [runbook-watchdog-served-attack.md](runbook-watchdog-served-attack.md) — incident steps when an attack was served
- [runbook-watchdog-database-monitor.md](runbook-watchdog-database-monitor.md) — the watchdog's read-only database users
- [runbook-watchdog-host-collector.md](runbook-watchdog-host-collector.md) — the host program that feeds the container, network and fail2ban watchers
- [runbook-clamav-unreachable.md](runbook-clamav-unreachable.md)
- [runbook-convert-worker.md](runbook-convert-worker.md) — file conversions from chat: health, limits, switches, first deploy, rollback
- [runbook-highlight-worker.md](runbook-highlight-worker.md) — the Highlight Studio worker container: network boundary, upload scanner, deploy, diagnose, rollback
- [runbook-model-kinds-rollback.md](runbook-model-kinds-rollback.md) — connector-service goes back past the media model kinds
- [runbook-web-picture-rollback.md](runbook-web-picture-rollback.md) — file-service goes back past picture cards
- [runbook-deep-research-alerts.md](runbook-deep-research-alerts.md) — who is told when a Deep research job is stuck or overspent, the security setup and its gaps, restore
- [runbook-deep-research-shared-link-takedown.md](runbook-deep-research-shared-link-takedown.md) — a reported private report link: take it down, unblock
- [runbook-deep-research-price-rule.md](runbook-deep-research-price-rule.md) — the second Deep research price rule: checks before the switch, signals, known gaps
- [runbook-deep-research-storage-rollback.md](runbook-deep-research-storage-rollback.md) — auth or research goes back past the new Deep research values
- [runbook-upload-scan-proof.md](runbook-upload-scan-proof.md) — the dynamic proof (EICAR through every upload entry point, then scanner down) before an upload change is called done
- [runbook-scraper-sidecar-down.md](runbook-scraper-sidecar-down.md)
- [runbook-public-feedback-spam.md](runbook-public-feedback-spam.md)
- [runbook-auth-rate-limits.md](runbook-auth-rate-limits.md)
- [runbook-registry-settings.md](runbook-registry-settings.md)
- [runbook-server-overloaded-by-builds.md](runbook-server-overloaded-by-builds.md)
- [runbook-production-disk-cleanup.md](runbook-production-disk-cleanup.md) — the disk target (10-20% used), what the deployer cleans after every deploy, safe manual commands, what never to run
- [runbook-high-latency.md](runbook-high-latency.md)
- [runbook-backups.md](runbook-backups.md) — nightly encrypted backups to Google Drive, install, restore, and the outside uptime check
- [runbook-database-recovery.md](runbook-database-recovery.md)
- [runbook-prisma-8-migration.md](runbook-prisma-8-migration.md) — the move from Prisma 7, and what to do when a database is refused
- [runbook-old-prisma-7-database.md](runbook-old-prisma-7-database.md) — a database older than `v1.367.4`: backup, start that release once, upgrade, way back
- [troubleshoot-tls.md](troubleshoot-tls.md)

### Routing & models

- [runbook-routing-misclassification.md](runbook-routing-misclassification.md)
- [runbook-model-pull-failure.md](runbook-model-pull-failure.md)
- [runbook-image-generation-failure.md](runbook-image-generation-failure.md)
- [runbook-connector-model-sync-failure.md](runbook-connector-model-sync-failure.md)
- [runbook-provider-call-rejected.md](runbook-provider-call-rejected.md)
- [runbook-voice-note-transcription-failed.md](runbook-voice-note-transcription-failed.md)
- [runbook-fabricated-web-facts.md](runbook-fabricated-web-facts.md)

### Local frontier (llama.cpp)

- [frontier-first-time-walkthrough.md](frontier-first-time-walkthrough.md)
- [frontier-troubleshooting.md](frontier-troubleshooting.md)

### Desktop agent & capability framework

- [runbook-capability-framework.md](runbook-capability-framework.md)
- [runbook-filesystem-capability.md](runbook-filesystem-capability.md)
- [runbook-process-capability.md](runbook-process-capability.md)
- [runbook-browser-capability.md](runbook-browser-capability.md)
- [runbook-screen-capability.md](runbook-screen-capability.md)
- [runbook-application-capability.md](runbook-application-capability.md)
- [runbook-audio-capability.md](runbook-audio-capability.md)
- [runbook-clipboard-notification.md](runbook-clipboard-notification.md)
- [runbook-recipe-engine.md](runbook-recipe-engine.md)
- [runbook-activity-memory.md](runbook-activity-memory.md)
- [runbook-cross-os-evidence.md](runbook-cross-os-evidence.md)
- [runbook-desktop-agent-security.md](runbook-desktop-agent-security.md)
- [runbook-desktop-agent-qa-release-gate.md](runbook-desktop-agent-qa-release-gate.md)
- [runbook-desktop-agent-release-channels.md](runbook-desktop-agent-release-channels.md)
- [runbook-tauri-shell-release.md](runbook-tauri-shell-release.md)
- [runbook-marketplace.md](runbook-marketplace.md)

### Fleet & enterprise

- [runbook-fleet.md](runbook-fleet.md)
- [runbook-fleet-enterprise-sso.md](runbook-fleet-enterprise-sso.md)
- [runbook-saml-sso-production-tenant.md](runbook-saml-sso-production-tenant.md)

### Workspace

- [runbook-workspace-automation.md](runbook-workspace-automation.md)

### Billing

- [billing-operations.md](billing-operations.md)
- [runbook-billing-reconciliation.md](runbook-billing-reconciliation.md)
- [runbook-display-fx-outage.md](runbook-display-fx-outage.md)
- [runbook-failed-billing-sweep.md](runbook-failed-billing-sweep.md)
- [runbook-price-change-notice.md](runbook-price-change-notice.md): switch the price change email on, read it, stop it
- [runbook-payg-credit.md](runbook-payg-credit.md) — deploying, verifying and killing PAYG connector credit
- [runbook-video-generation-failure.md](runbook-video-generation-failure.md) — a video job stuck, timed out or failed
- [runbook-media-job-stuck-or-vendor-down.md](runbook-media-job-stuck-or-vendor-down.md) — a multi-scene video, voice, music or picture job stuck, a vendor down, where the money hold is, switches, migration order
- [vendor-shutdowns.md](vendor-shutdowns.md) — vendor models that close, with dates
- [runbook-stale-shared-dist-after-pull.md](runbook-stale-shared-dist-after-pull.md)
- [runbook-smart-app-control-blocks-native-binaries.md](runbook-smart-app-control-blocks-native-binaries.md) — local tests fail with "An Application Control policy has blocked this file"
