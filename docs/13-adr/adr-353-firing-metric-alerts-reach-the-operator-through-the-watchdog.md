# ADR-353: Firing metric alerts reach the operator through the watchdog

- Status: Accepted
- Date: 2026-12-31
- Asked by: the owner's Deep research plan (alerts for stuck or overspent jobs)

## Context

Prometheus evaluates the Deep research rules, but this stack has no Alertmanager: a firing rule showed on `/alerts`
and in Grafana only, so nobody was told. The security watchdog already mails the operator, dedupes, digests and keeps
a history.

## Decision

1. A watchdog operations job, `metric-alerts`, reads `GET /api/v1/alerts` of `WATCHDOG_PROMETHEUS_URL` every minute.
2. It forwards only firing alerts whose `component` label is on a short list (today `deep-research`).
3. An alert that starts is one watchdog event: `severity: critical` is a confirmed threat (mailed at once), anything
   else is suspicious (digest). An alert that stops is an `info` event (stored, not mailed).
4. A failed read changes nothing and clears nothing. The names that were firing are kept in the watchdog's Mongo.
5. The thresholds stay where the facts are: research-service computes the counts from the `research.deepAlerts.*`
   settings, and the rules compare them with zero.

## Consequences

- A second component is one more entry in the list.
- A critical metric alert appears among security alerts and uses the threat wording of that mail. The source
  `metric-alerts` and the alert name in the text tell them apart.
- If the watchdog is down, nothing is forwarded; its own heartbeat and self-test cover that.
- An alert that clears and fires again while its watchdog alert is still unread only raises its counter.

## Alternatives

- Alertmanager: another service, its own mail settings and a second inbox.
- A mailer in research-service: a fourth copy of claim, retry and budget logic.
