# Change - Watchdog says whether an attack worked, groups scanner runs and does not lose notifications

## Files

Service:

- `apps/claw-security-watchdog/**`

Frontend, watchdog screens and words:

- `apps/claw-frontend/src/app/(portal)/admin/security/watchdog/**`
- `apps/claw-frontend/src/components/admin/watchdog/**`
- `apps/claw-frontend/src/hooks/admin/**/*watchdog*`
- `apps/claw-frontend/src/utilities/**/*watchdog*`
- `apps/claw-frontend/src/types/*watchdog*`
- `apps/claw-frontend/src/constants/*watchdog*`
- `apps/claw-frontend/src/enums/watchdog-*`
- `apps/claw-frontend/src/repositories/admin/*watchdog*`
- `tools/affected/index.mjs` (pre-push runs the whole suite when the changed files do not fit one Windows command line; this change hit it)
- `tools/__tests__/gate-correctness.test.mjs`
- `rules/23-git-commits-hooks-and-release-gates.md`
- `apps/claw-frontend/src/repositories/shared/query-keys.ts`
- `apps/claw-frontend/src/lib/i18n/**/*watchdog*`
- `apps/claw-frontend/src/constants/routes.constants.ts`
- `apps/claw-frontend/src/proxy.ts`
- `apps/claw-frontend/src/__tests__/middleware.test.ts`
- `apps/claw-frontend/CLAUDE.md`

Frontend, shared pieces and tests touched in the same batch:

- `apps/claw-frontend/src/components/common/data-table.tsx`
- `apps/claw-frontend/src/components/common/responsive-table.tsx`
- `apps/claw-frontend/src/types/component.types.ts`
- `apps/claw-frontend/src/components/chat/recording-waveform.tsx`
- `apps/claw-frontend/src/app/__tests__/color-contrast-tokens.test.ts`
- `apps/claw-frontend/src/app/__tests__/route-group-metadata.test.ts`
- `apps/claw-frontend/src/components/marketing/**/__tests__/*-pages.test.tsx`
- `apps/claw-frontend/src/hooks/plans/__tests__/use-plan-form-page.test.ts`

Deployment, edge and host:

- `.env.example`
- `docker/docker-compose.dev.services.yml`
- `docker/docker-compose.prod.services.yml`
- `scripts/install.sh`
- `scripts/install.ps1`
- `infra/fail2ban/filter.d/claw-nginx-scan.conf`
- `infra/fail2ban/jail.d/claw-nginx.local`
- `infra/nginx/nginx.conf`
- `infra/nginx/locations.conf`
- `infra/nginx/nginx.distributed.conf.template`
- `infra/watchdog-db-provision/provision.sh`
- `infra/security-samples/scanner-paths.json`

Tools tests:

- `tools/__tests__/fail2ban-*.test.mjs`
- `tools/__tests__/nginx-*.test.mjs`
- `tools/__tests__/watchdog-*.test.mjs`
- `tools/__tests__/helpers/fail2ban-scan-samples.mjs`
- `tools/__tests__/helpers/nginx-log-lines.mjs`

Docs:

- `docs/03-architecture/watchdog-data-flow.md`
- `docs/04-backend/watchdog-*.md`
- `docs/04-backend/service-guide-security-watchdog.md`
- `docs/05-frontend/watchdog-*.md`
- `docs/06-data/watchdog-data-dictionary.md`
- `docs/06-data/environment-variables.md`
- `docs/08-runtime-devops/watchdog-*.md`
- `docs/08-runtime-devops/security-watchdog-infra.md`
- `docs/08-runtime-devops/nginx-reference.md`
- `docs/11-runbooks/README.md`
- `docs/11-runbooks/runbook-watchdog-*.md`
- `docs/11-runbooks/runbook-security-watchdog-setup.md`
- `docs/11-runbooks/runbook-production-host-hardening.md`
- `docs/13-adr/adr-277-watchdog-verdicts-search-export-and-quieter-detectors.md`
- `docs/13-adr/adr-278-watchdog-attack-outcome-and-grouping.md`
- `docs/13-adr/adr-index.md`
- `docs/15-ai-context/ai-context-pack.md`
- `docs/README.md`
- `docs/wiki/security/security-watchdog-service.md`
- `docs/changes/2026-12-10-watchdog-attack-outcomes-and-alerting.md`
- `docs/qa-evidence/2026-12-10-watchdog-attack-outcomes.md`

Maps and generated files:

- `context/environment-ownership-map.md`
- `context/testing-map.md`
- `context/workspace-map.md`
- `wiki/*`
- `.ai/BOOTSTRAP.md`
- `.ai/manifests/*.json`

## Before

- A web attack alert did not say what the server answered. A path traversal that worked would have been graded `Low`, the
  same as a refused one.
- One scanner run showed as several unrelated rows, and the alert named no source and no next step.
- A notification that failed to send was never retried.
- Under a large stored history some queries were slow and the event queue had no cap.

## Change

- Every HTTP attack carries an outcome (served, refused at the edge, not found, unknown and so on). A served traversal or
  system-file request is a critical incident with an immediate email. `unknown` is never treated as safe (ADR-278).
- Scans that got no content are grouped into campaigns; those refused at the edge are background noise in their own view.
  Nothing is auto-closed and nothing is banned by the service.
- Alerts gained detail, guidance from one detector catalog, triage (notes, snooze, resolve, bulk acknowledge, expiring
  suppressions), an optional signed webhook, a self-test, retention archiving and offline address data.
- Failed sends go to an outbox and are retried. Slow queries fixed and the event queue capped. Detector false positives
  and false negatives found in testing were fixed.
- New admin screens (dashboard, suppressions, one address) in 13 locales; an Events page crash and contrast problems found
  by the accessibility run were fixed.
- Nginx access log format and fail2ban filters changed together; new `WATCHDOG_*` settings in the env template, installers
  and compose files.

## Now

- An alert answers what happened, whether it worked, who sent it and what to do.
- The incident that started this: ClawAI was NOT exposed by it.
- Known limits:
  - fail2ban filter files on the production server are installed by hand. A deploy does not change them, so they are
    unchanged until someone installs them.
  - Some injection payload shapes are still not detected.
  - AI analysis stays off.
  - The outcome is inferred from the access-log line; request bodies are not logged.

## Why

The owner could not tell from an alert whether an attacker had received a file.
