# Deep Research

Status: built and deployed, **switched off for everyone**. It is not available yet; nothing public offers it.

Deep research is a research mode and a paid job: a long question is planned, read across many public sources, and answered
with a cited report. Decisions: [ADR-307](../docs/13-adr/adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
[ADR-308](../docs/13-adr/adr-308-search-providers-are-data.md), [ADR-309](../docs/13-adr/adr-309-research-may-ask-a-paid-vendor-for-public-content.md).

- **Where it runs.** `claw-research-service` in two roles: `api` (requests) and `research-worker` (jobs and the catalogue
  probe). Dev runs both in one container (`RESEARCH_ROLE=all`). The worker is a row under the Research group on the status
  page and in the admin health view.
- **Source catalogue.** Public sites by country and type. Admins add rows, import a JSON or NDJSON file or pasted text
  (scanned like every upload, preview first, errors per line, audited), and run a catalogue-wide probe job (polite,
  bounded, runs in the worker). A nightly probe of the oldest rows exists and is off by default. All numbers are registry settings.
- **Privacy.** Short excerpts with their link, never raw pages. Vendors get only search words or a public link. Jobs and
  excerpts go with the job, the account and the retention.
- **Removal.** The public page "How we read the web" has a removal section. An admin blocks a domain from all reading at
  once (refuses it and its subdomains, switches off its catalogue rows, purges its cached pages, audited). Stored job
  excerpts are not purged by domain yet.

Skills: `add-a-source-to-the-research-catalog.md`, `probe-a-platform.md`. Service guide:
[research](../docs/04-backend/service-guide-research.md). See also [[Research-and-Web-Crawling]] and [[Search-Providers]].
