# ADR-253: Very large research is a bounded background job a person starts

- Status: Accepted (2026-12-01). Built and checked on the local stack; not deployed.
- **Partly superseded by [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md)** (decided 2026-12-17, not
  built): decision items 1 (only the page starts a job), 2 (Free never), 9 (providers; Google never asked) and 10 (no model
  writes queries) and the "Cost per job and who pays" section. The engine (leases, slices, cancel, stop rules, pages
  through `FetchService`) is unchanged. Search sources are now data ([ADR-308](adr-308-search-providers-are-data.md)).
- Plan: [research engine](../implementation/autonomous-research-engine-plan.md), L4-L5; the "not built" list of
  [ADR-248](adr-248-research-bounds-are-enforced-where-the-run-happens.md).
- QA: [deep-research-jobs](../qa-evidence/2026-12-01-deep-research-jobs.md).
- Code: `apps/claw-research-service/src/modules/deep-research/`, frontend `/deep-research`.

## Context

The plan sketched 100 to 1,000 queries for the deepest research. A research run must answer within its 52 s work
deadline (chat drops it at 60 s), so no such bound can be enforced inside a run. ADR-248 said so and left it out.

## Decision

1. **A job, started only by a person.** `POST /research/deep/jobs` is the only way in: no internal or service-token
   route exists, so no model, chat turn or Thread can start one. The body must carry `acknowledgeUsage: true`.
2. **Off by default, twice.** A database switch (`research_job_configs`, default off) and per-plan rows
   (`research_job_plan_limits`; no row or 0 jobs a month = off). No row is seeded. **Free can never have a row**
   (refused by the admin API and ignored by the code). No env var.
3. **Hard caps**, each the lowest of a code ceiling, the platform setting, the plan row and what the user asked:

   | Bound                         | Code ceiling | Default setting |
   | ----------------------------- | ------------ | --------------- |
   | searches per job              | 1,000        | 300             |
   | pages opened per job          | 300          | 100             |
   | running minutes per job       | 180          | 60              |
   | jobs running at once (all)    | 5            | 1               |
   | active jobs per user          | 3            | 1               |
   | jobs queued (all)             | 100          | 10              |
   | jobs a day (all users)        | 500          | 10              |
   | jobs a month per user         | 1,000        | per plan        |
   | milliseconds between searches | 500-60,000   | 2,000           |

   One user may also start at most 20 jobs a UTC day, cancelled ones included (a job cancelled before its first
   search counts against no other limit, so start-and-cancel would otherwise be free).
   Every job also ends 24 h after it was created. Money caps are optional: per job (plan row), per platform month
   (setting) and the plan's research money budget of ADR-248.

4. **Charged before the call.** Searches and pages are counted on the job before they are sent, inside a write fenced
   by the job's lease token. A crash can only make a job do less, never more.
5. **Slices.** One slice sends at most five searches (paced), records what they found, then reads that slice's share
   of pages (30 s). All state is in the database: `research_jobs`, `research_job_sources`.
6. **Leases.** A worker owns a job for 120 s plus five search intervals (so the shared pacer can never outlast it)
   and renews it before every search. A dead worker's job is taken over
   when the lease runs out. A job that restarts more than five times without recording anything ends. A worker that
   lost its lease writes nothing. A clean shutdown gives its jobs back.
7. **Cancel** is checked before every search. A job nobody holds ends at once. A cancel never waits out a back-off:
   releasing a job with a cancel waiting is refused and the job is ended instead (found live, 2026-12-01). What was
   found is kept.
8. **Stop rules:** search, time and money caps; 20 searches in a row with nothing new; no new query left; 12 failed
   searches in a row; the allowance ran out; no free search provider; the admin switch; the plan no longer allows it
   (re-checked every slice; an unreadable plan waits and spends nothing).
9. **Providers.** Searches go only to the expansion providers of the research engine's cost rule (Ollama Web,
   SearXNG, or a provider an admin marked `expansion`), with a route that sends Google to nobody, so **SerpAPI is
   never asked**. The per-provider breaker applies. A rate-limit answer pushes every job search back 30 s and the job
   waits with exponential back-off (30 s doubling to 10 min) without holding a platform slot.
10. **Queries are written by code, with no model call.** The user's topic and sub-questions first; then the topic plus
    one word that titles from at least two sites share (not a form of a word the user already used); then
    `site:<domain>` for registry sites (shops excluded). So page text can add at most one word of letters and digits
    to a query and can never carry a URL, an operator or a secret.
11. **Pages** go through `FetchService` only (SSRF, robots, domain policy, size limits). Links on pages are not
    followed. At most five pages per site. A thin shell is not counted as read.
12. **Result = a normal research run.** The job's `ResearchRun` (workflow `SEARCH_THEN_FETCH`) gets the shared
    `EvidenceBundle`: at most 40 sources, read pages first, copies dropped, `sanitizeForLlm` and the B5 validation
    applied; its one added warning is fixed text and numbers. Sources go to the evidence store, so the citation-verify
    route works on it. **In chat:** "Use in a new chat" writes the sources into that chat's research memory for the
    owner only; a research turn there reuses up to 3 that match and any page already read.

## Cost per job and who pays

- **Money charged to users: none.** No PAYG hold, no wallet debit, no new price.
- **The platform pays the providers.** With the local setup (Ollama Web Search only) a job costs no per-call money
  beyond the platform's Ollama plan. The job calls **no model**.
- **The user's allowance** is used, through the existing path: every search network call holds one `WEB_SEARCH` unit
  (one search can be up to 3 calls) and every page one `WEB_FETCH` unit, consumed only when delivered. When the
  allowance runs out the job stops. The start form says this and asks for consent.
- **Estimated cost** = counted calls times the admin's unit prices (ADR-248), written to the research ledger while
  the job runs. Upper estimate of a job: `queries x 3 x dearest search price + pages x page price`. Every price
  starts at 0, so money caps do nothing until prices are set; the count caps and the daily job cap bound spend anyway.
  With the default settings, all users together can run at most 10 jobs x 300 searches = 3,000 searches a day.

## Consequences

- A job on a free provider can be slow: local Ollama searches often took 8-10 s or timed out. 1,000 searches at the
  default 2 s pace need at least 33 minutes.
- Queries from shared title words are weaker than model-planned ones, and registry site searches often add little for
  a narrow topic. This is the price of no model cost.
- A job writes one `search_runs` row per search and one `fetch_jobs` row per page, like any research.
- Jobs and their sources are deleted 30 days after they end; the research run and ledger keep their own retention.
- Without shutdown hooks in `main.ts`, a deploy leaves a running job's lease to expire (up to 120 s) before another
  worker resumes it.
- Rule 66: no public marketing claim yet, because the feature is off for every plan. The page for the research
  flagship must describe it in the change that switches it on for a plan (owner decision needed).

## Not built (next steps)

- Model-written query plans and synthesis (a report written by a model): needs a model-cost decision.
- Official platform APIs (OpenAlex, arXiv, PubMed ...) inside jobs, per-API rate limits, caption files, link
  following and non-English query planning.
- Attaching a whole job bundle to a chat message or a Thread generation job: today chat uses the research memory
  (up to 3 sources a turn); thread-generation has no way to pick a job.
- A notification when a job finishes; server push of progress (the page polls every 4 s while a job is active).

## Rejected

- **A longer synchronous run:** chat, Threads and nginx all drop it long before 100 searches.
- **A RabbitMQ message per slice:** a redelivery would need the same lease and charging rules in the database, and
  pacing and back-off would live in two places.
- **Skipping the allowance for jobs:** it would be a second, unmetered path to paid providers.
