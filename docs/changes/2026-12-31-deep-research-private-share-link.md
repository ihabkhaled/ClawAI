# Deep research: a private live share link

## Before

A Deep research report could be read only by its owner, or copied into a chat and shared as a chat snapshot.

## After

The job page has a Share button. It makes a private link that shows the report, the research state and the read web
sources to anyone holding it, without signing in, and follows a running job. The owner picks 2, 3 or 12 hours, 7 or
30 days, or no end, can replace the link and can stop it. It also ends when the report expires or the job is removed.

## Why

The owner asked for a private live link (plan task 4.7 and 4.8). The token design is
[ADR-355](../13-adr/adr-355-a-private-deep-research-link-keeps-its-token-out-of-every-url.md).

## Rollout

**Dark until `research.deepShare.enabled` is turned on.** One additive research migration
(`20261231190000_deep_research_share_links`). Deploy research-service and nginx before or with the frontend. Turning
the switch off takes every link down. An administrator takes down one reported link with
`POST /research/deep/admin/shares/takedown` and the token; that job cannot be shared again. Rollback: the previous images ignore the table.

## Added before switch-on

An edited report is labelled "Edited by the person who shared it" and lists only the sources its text still cites; the
editor warns that saving publishes on a live link; bracketed addresses no longer keep a token; the
[takedown runbook](../11-runbooks/runbook-deep-research-shared-link-takedown.md) is written.

## Not built

Password, permission switches, translation and export for visitors, saved revisions, a share button on the chat card,
a marketing page.

## Follow-up: watchdog budget

The new nginx zone `research_deep_share` was missing from the security watchdog's rate-limit budgets, so its
429s would have been counted against another zone and CI failed on `traffic.spec.ts`. It is now listed. The
standalone watchdog repository has no nginx zone list, so nothing to sync there.
