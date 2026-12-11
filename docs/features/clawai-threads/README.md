# ClawAI Threads - status

**Status (checked against the records on 2026-12-11): live in production. Some verification is
still open (listed below).** This replaces the NO-GO verdict of 2026-10-06, whose rollout and
generation blockers have since closed. Source of truth: the
[implementation plan](../../superpowers/plans/2026-10-04-clawai-threads-implementation-plan.md),
[product spec](../../02-business-product/clawai-threads-product-spec.md),
[architecture](../../03-architecture/clawai-threads-architecture.md) and
[ADR-159](../../13-adr/adr-159-clawai-threads-two-service-architecture.md) /
[ADR-160](../../13-adr/adr-160-threads-account-deletion-propagation.md).
The plan listed 18 separate SDLC files; this single page replaces them because
each would only restate those documents. That is a stated deviation.

## What is live

Isolated services (4019 and 4020, own databases and queue), immutable chat
snapshots, spend cap and per-call holds, 3-5 author preference votes on candidate
drafts, Judge selection and review with the agreement percentage reported,
Judge 80 / Critic 75 gates, owner approval, edit revalidation,
change requests, comments, reactions, reports, moderation, account deletion,
13-locale UI, public hub and article, sitemap and RSS. Added since the launch: the public Board
([ADR-177](../../13-adr/adr-177-threads-board-search-is-a-postgres-projection.md)), threaded
comments ([ADR-180](../../13-adr/adr-180-threaded-comments-votes-mentions-and-community-notifications.md)),
self-healing generation
([ADR-181](../../13-adr/adr-181-thread-generation-heals-itself-by-failure-class-and-resumes-at-the-failed-phase.md)),
translation into every app language
([ADR-217](../../13-adr/adr-217-published-threads-are-translated-into-every-app-language.md)), and
email, in-app and web push notices
([ADR-164](../../13-adr/adr-164-user-notifications-live-in-auth-service-and-are-requested-by-event.md),
[ADR-166](../../13-adr/adr-166-web-push-is-an-opt-in-channel-of-user-notifications.md)).

## The 2026-10-06 blockers, now

| Blocker                                | Now                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A live run that reaches publication | Closed 2026-10-07 for included models: glm-5.2 on every role passed research, authors, consensus, Judge and Critic, was approved by the owner and went live ([record](../../qa-evidence/2026-10-06-clawai-threads-launch.md), finding 15).                                                                                                                                                                |
| 2. Plan and custom-role matrix (L06)   | Closed on the local stack. Starting a run was accepted for admin, Free, Starter, Plus and Pro on 2026-10-07; enabled, locked and hidden plan states and a custom role were walked on 2026-11-30 ([record](../../qa-evidence/2026-11-30-threads-generation-access.md), [ADR-242](../../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md)). No record of that matrix on production. |
| 3. Production rollout                  | Closed. On 2026-11-02 the translation browser spec passed 6 of 6 on https://claw-ai.co and 576 of 576 translated copies were ready ([record](../../qa-evidence/2026-11-02-thread-translations.md), open gaps).                                                                                                                                                                                            |
| 4. Lighthouse on the article page      | Closed locally on 2026-12-11: accessibility 1, best practices 1, SEO 1, performance 0.95 (desktop), after fixing metadata that was served in `<body>`. The article is in both Lighthouse configs ([how](../../09-testing/lighthouse-ci.md)); CI has not run it yet.                                                                                                                                       |

## Still open

1. No record of a full run on the credit models (Claude, GPT, Grok) reaching publication. The
   last production retry recorded on 2026-10-27 failed at the Judge
   ([record](../../qa-evidence/2026-10-27-thread-generation-recovery.md)).
2. The owner walk-through of translations and a native-reader review of them
   ([record](../../qa-evidence/2026-11-02-thread-translations.md)).

## Verified live at launch (2026-10-06, local stack)

Public read, community and owner APIs; anonymous/admin/FREE access; IDOR 404s;
XSS inertness; reaction uniqueness under concurrency; 11 widths plus Arabic RTL
on the article. Defects found and fixed:
[change record](../../changes/2026-10-06-threads-live-qa-fixes.md).

## Public pages and tours

Public page `/features/threads`, the home band, export, share and live stages:
[change record](../../changes/2026-10-07-threads-marketing-export-share.md). Screenshots and how to
retake them: [marketing-screenshots.md](marketing-screenshots.md).

## Shipped from the pack

TOON export, automatic admin ticket on final failure, the views/signed-in readers
counter ([change record](../../changes/2026-10-07-threads-views-counter.md)), the notices above and
a per-plan switch for generation (ADR-242). The reader-identity modal was left waiting on a privacy
decision.

## Rollback

Unpublish is atomic and removes an item from reads, sitemap and RSS. The two
services can be stopped without touching chat; the frontend routes fail closed.
