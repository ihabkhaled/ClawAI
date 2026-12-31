# Runbook: Deep research alerts, security setup and restore

Owner of every alert and open risk below: the operator (the owner of claw-ai.co).

## Who is told

Prometheus evaluates `infra/prometheus/rules/deep-research.rules.yml`. The security watchdog reads the firing alerts
every minute (`WATCHDOG_PROMETHEUS_URL`, [ADR-353](../13-adr/adr-353-firing-metric-alerts-reach-the-operator-through-the-watchdog.md))
and mails them: `critical` at once, `warning` in the digest. They are listed with source `metric-alerts` on
`/admin/security/watchdog/alerts`. If the `metric-alerts` job shows as idle or stopped there, nothing is mailed; the
alerts are still on Prometheus `/alerts`.

## The per-job alerts

The counts come from research-service; the thresholds are admin settings, group "Deep research alerts". A count has no
job id (metrics carry none): find the job on `/research/deep-dashboard`.

| Alert                                     | Fires when                                                                                              | Setting                                              | First step                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ClawDeepResearchJobStuck` (critical)     | a job not ended has not moved (RUNNING, WRITING, EXTENDING), or is past its lifetime or answer deadline | `research.deepAlerts.stuckAfterMinutes` (60)         | Check `claw-research-worker` and chat-service (WRITING). See [runbook-research-worker](runbook-research-worker.md). The owner may cancel the job. |
| `ClawDeepResearchJobOverspent` (critical) | a job's cost passed its limit by more than the tolerance, or one call was billed above its hold         | `research.deepAlerts.overspendTolerancePercent` (10) | The platform pays the difference. Check the vendor unit prices on `/research/providers`; stop Deep research with its switch if it repeats.        |
| `ClawDeepResearchJobUnderSuccessLine`     | a delivered job had fewer searches answered, or pages read, than the line                               | `research.deepAlerts.successLinePercent` (30)        | Read the failure reasons on the dashboard: a vendor or a blocked site family.                                                                     |
| `ClawDeepResearchRefundedForOurFault`     | a job failed, or ended with no report or no answered search, so its count and price went back           | `research.deepAlerts.windowHours` (24)               | Read the stop reason; check the refund reached the wallet ([price rule runbook](runbook-deep-research-price-rule.md)).                            |

A job that is owed a settlement is a separate alert, `ClawDeepResearchSettlementStuck`.

## Security setup

Held, and checked by `tools/__tests__/deep-research-security-setup.test.mjs` on the production compose files: the
research worker has no port, drops every capability, cannot gain privileges, has no docker socket and has memory and
process limits; research API and Prometheus listen on loopback; the watchdog publishes no port; nginx has no route to
any `/api/v1/metrics`; the research and auth databases, RabbitMQ and Redis listen on loopback and have a password.

Open, not changed (residual risk, each needs its own change and a rehearsal):

| Gap                                                            | What it means                                                           | Lower-loss option                                             |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `research-service` and `research-worker` read the whole `.env` | code that runs there can read every other service's secrets             | one env file per service holding only its own references      |
| One RabbitMQ user and one Redis password for all services      | any service can read or write any queue and key                         | a broker user per service with permissions; Redis ACL users   |
| The research API container does not drop capabilities          | wider than the worker                                                   | the worker's `cap_drop` and `no-new-privileges`, after a test |
| No TLS between services and Postgres, Redis, RabbitMQ          | a container on `claw-network` could read that traffic                   | TLS on the stores                                             |
| Backup copies on Drive can be deleted by root on the server    | an attacker with the server can remove backups (30 days in Drive trash) | a remote that the server can only append to                   |

## Restore

`bash scripts/backup/restore-proof.sh` (made-up rows, throwaway nested Docker) now also applies the real research and
auth migrations, fills jobs, call ledger, sources, wallets, ledger and admissions, restores them and compares every
row, that deleted reports stay without text, and the reconciliation list. It prints the recovery time.

- **Recovery point:** the last nightly backup, so up to 24 hours of jobs and money can be lost, plus the release
  backups. A job or charge made after it does not exist after a restore.
- **Recovery time:** printed by the proof for made-up data. A real restore grows with the size of the data.
- **Before dispatch is reopened after a real restore:** keep Deep research switched off and `research-worker` stopped;
  list unsettled jobs (`settledAt IS NULL`), charges in `HELD` or `UNKNOWN` and jobs with `heldMicroUsd > 0`; compare
  the wallet with its ledger and the vendor invoices for the lost hours; then start the worker.
- **Reports deleted after the backup come back** with the restore. Delete them again from the list of deletions of the
  lost hours, where one exists (audit log).
- Share links are not on main yet; a restore that brings back a revoked link must be handled when they land.

## Checks

```bash
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W)/infra/prometheus:/p:ro" -w /p/rule-tests \
  --entrypoint promtool prom/prometheus:v3.5.5 test rules deep-research.rules.test.yml
DEEP_ALERTS_TEST_DATABASE_URL=postgresql://...throwaway npx vitest run deep-alert-gauges
node --test tools/__tests__/deep-research-security-setup.test.mjs
```
