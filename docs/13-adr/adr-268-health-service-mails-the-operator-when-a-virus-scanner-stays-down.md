# ADR-268: health-service mails the operator when a virus scanner stays down

- Status: Accepted (2026-12-03, owner order "fix them all"). Built and tested; deploy state is in the QA record.
- Amends: [ADR-113](adr-113-prometheus-for-operational-metrics.md) (no alerting) and
  [ADR-259](adr-259-highlight-upload-is-checked-in-the-isolated-worker-with-clamav.md) (scanner health was only shown).
- Rules: [rule 69](../../rules/69-security-pass-on-every-change.md), [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).
- QA: [antivirus-down-alert](../qa-evidence/2026-12-03-antivirus-down-alert.md).
- Code: `apps/claw-health-service/src/modules/health/` (`services/scanner-alert.service.ts`,
  `managers/scanner-notice.manager.ts`, `utilities/scanner-alert.utility.ts`, `adapters/alert-*.adapter.ts`,
  `constants/scanner-alert.constants.ts`).

## Context

A scanner that is down refuses uploads (fail closed), and the only signal was the admin status page. On 2026-09-24
uploads failed for about 10 hours. This stack has no alert mechanism: `prometheus.yml` has no `rule_files`, there is no
Alertmanager, and Grafana alerting is not provisioned. Existing notification channels are per-user notices (auth-service,
which need a kind, a user id and copy in 13 locales) and one operator mail, the deployment notice to `CONTACT_EMAIL_TO`.

## Decision

1. **health-service evaluates and mails.** It already holds the scanner rows. Every 30 s it reads the cached snapshot (the one
   the exporter and status page share) and watches `clamav`, `highlight-clamav` and `highlight-clamav-signatures`.
2. **Operator mail to `CONTACT_EMAIL_TO`**, through the shared SMTP transport and the existing `CONTACT_*` values, sent
   by health-service itself so an unwell auth-service cannot swallow it. English, like the deployment notice. No new
   service, variable or secret. Fixed copy and timestamps only.
3. **Sustained outage only.** Down for 10 minutes with at least half of the readings failing. Longer than the daily
   signature-reload blip (one sample) and the longest reload seen (about 7 minutes); a crash loop still alerts.
4. **Once per incident, plus one recovery.** Recovery needs 10 minutes up. The open incident is one Redis key per row
   (`claw:health:scanner-alert:<row>`, `pending|<start>` for 5 minutes, then `sent|<start>` for 30 days), so a restart
   or a deploy does not mail it again.
5. **An alert beats a perfect dedupe.** Redis unreachable: send, and dedupe in memory. A failed send releases the claim
   and is retried every 5 minutes, at most 24 times. A claim left by a crash expires and is taken again.
6. **Not measured is not down.** No row (source service down, scanner disabled) starts nothing, and a hole of more than
   3 minutes forgets what was pending. Signature age is judged only while that scanner is up.

## Consequences

- health-service now depends on Redis (`ioredis`, through `AlertStateAdapter`) and on outbound SMTP.
- No alert when health-service itself, the host, the mail provider or the source service (file-service, live-service) is
  down. An outside uptime check would be needed for that.
- A restart during an outage restarts the 10-minute clock; with an alert not yet sent it is only delayed.
- file-service's ClamAV reports no signature age, so stale signatures are alerted for the Highlight scanner only.
- Adding a scanner means one entry in `SCANNER_ALERT_TARGETS`; a spec fails when a `*clamav*` probe row has none.

## Alternatives rejected

- Prometheus rules with Alertmanager, or Grafana alerting: a new service, or SMTP settings and provisioning in another
  container, for three conditions.
- A `user.notification_requested` event to admin accounts: needs a new kind, 13 email copies, frontend keys, and the
  admin user ids; and it depends on auth-service and RabbitMQ.

## Addendum 2026-12-12: Prometheus rules next to the mail

Owner order: the scanner also gets Prometheus alert rules. Prometheus still has no Alertmanager, so the mail stays the only
notification; the rules (`infra/prometheus/rules/scanner.rules.yml`) are evaluated and visible on `/alerts` and add the one case the
mail cannot see, scans failing while the probe answers (`claw_file_antivirus_scans_total`, new). Same 10-minute debounce, tied by a
test. The daily reload no longer shows as down for its first 20 seconds (`CLAMAV_HEALTH_GRACE_MS`) and a stream scan retries a
refused connection for 10 seconds; scans themselves still fail closed. Runbook: `runbook-clamav-unreachable.md`.
