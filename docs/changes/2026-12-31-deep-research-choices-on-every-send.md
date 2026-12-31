# 2026-12-31: every Deep research send offers the language and source date choices

## Before

Only the Deep research page asked which languages to search and which publication dates. A job started from chat,
Compare, a lab or the AUTO suggestion was always automatic.

## After

1. The same Advanced fields are under the Deep research entry of every composer, and on the suggestion card.
2. All ten chat send bodies accept `languageScope`, `researchLanguages`, `dateScope`, `dateFrom` and `dateTo`;
   chat-service passes them to the job and does not keep them for the model run.
3. research-service's internal start accepts them and checks them like the page's start.
4. An incomplete choice sends nothing and says why.

## Deploy

research-service first, then chat-service, then the web app: the older internal start refuses an unknown field. No
migration, setting or environment variable. Rollback: revert the web app and chat-service first.

Stale when: the scope fields of a job start change.
