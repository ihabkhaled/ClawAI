> **DRAFT.** This is a draft of the public README for this project's own standalone repository.
> It is not published anywhere. See [`DRAFT-NOTICE.md`](DRAFT-NOTICE.md) before changing or
> publishing anything in this directory.

# Security Watchdog

Always-on, AI-assisted security monitoring for a production host: server logs, network traffic,
nginx/reverse-proxy logs, containers, MCP servers, databases (Postgres/Redis/Mongo), TLS
certificates, and known vulnerabilities — watched continuously, not polled on a schedule.

## Why

Most intrusions and misconfigurations on a small-to-mid-size production host are found after the
fact, by someone noticing something odd and going looking. This project exists to notice first: it
watches the signals that usually only get checked during an incident post-mortem, tries to safely
verify a suspicious event before ever raising an alert (to keep false positives rare), and alerts a
human with an AI-written explanation of what it saw and why it matters.

## What it does

- **Watches, continuously** — not a cron job. Each subsystem (log watching, network, nginx,
  containers, MCP, database watchers, certificate expiry, vulnerability scanning) is an
  independent, always-running module.
- **Verifies before it alerts.** A handful of AI models analyze a suspicious event and, where
  possible, attempt a safe, isolated reproduction of the suspected issue before an alert ever
  reaches a human — the goal is a low false-alarm rate, not a noisy firehose.
- **Alerts two ways.** An admin dashboard, and email, each alert including a plain-language
  explanation of what was seen.
- **Can act, carefully.** On a clear, well-correlated, whitelisted case it can take a bounded
  remediation action (for example, temporarily blocking a source). This is **off by default** and
  stays off until it has been proven safe and explicitly turned on — see "Safety defaults" below.
- **Watches itself.** It is itself a target: anything that can silence or tamper with it would
  defeat everything else it does. It keeps a tamper-evident record of its own activity, checked by
  a free external uptime monitor, so going dark is itself an alert.
- **Keeps a retained, archived history.** Findings and events are kept for a configurable window
  (90 days by default) and are archived to a separate, pluggable storage target _before_ being
  deleted — never the other way around.

## Status

This project is under active development. See the repository's own issue tracker (once this repo
exists) for what's built versus planned; as of this draft, the retention/archival module and the
shared module-loading skeleton are the only pieces that are complete and tested.

## Safety defaults

Automatic remediation actions are **disabled by default** and must be explicitly enabled by an
operator who understands the risk: a false positive that can act on its own is a bigger problem
than the intrusion it was meant to catch. Every action this project can take is drawn from a fixed,
documented, reviewed list — never an open-ended "do whatever the model suggests."

## Quick install

See [`INSTALL.md`](INSTALL.md).

## License

Apache License 2.0 — see [`LICENSE`](LICENSE).

## Security

If you believe you've found a vulnerability in this project, please do not open a public issue.
(Draft note: a real disclosure email/process goes here once this repo is public.)
