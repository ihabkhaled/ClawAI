# ADR-307: Deep research is a research mode and a paid job

- Status: Accepted (2026-12-13, owner answers; written 2026-12-17). **Built; open to everyone since 2026-12-18.** Since the launch Free has 2 jobs a month, and the fixed price is replaced by a bought budget ([ADR-311](adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md)). What follows is the text of the decision as written. Every item below is the
  target for the Deep research programme; the slices land dark behind the existing main switch. Nothing here changes
  production until a slice says so.
- Supersedes, partly: [ADR-253](adr-253-very-large-research-is-a-bounded-background-job.md) sections 1 (a job is
  started only by a person on the page), 2 (Free can never have it), 9 (providers: Google is never asked), 10 (queries
  are written by code with no model) and its "Cost per job and who pays" section (no money charged). Everything else in
  ADR-253 (leases, slices, cancel, stop rules, pages through `FetchService`, the result as a normal research run) stays.
- Extends: [ADR-281](adr-281-a-finished-deep-research-job-asks-academic-apis-writes-a-cited-report-and-tells-its-owner.md)
  (its short report by one platform model call becomes the notes step; the long report is written as item 5 says).
- Companions: [ADR-308](adr-308-search-providers-are-data.md) (where the searches go),
  [ADR-309](adr-309-research-may-ask-a-paid-vendor-for-public-content.md) (paid vendors for public content).
- Rules: [rule 28](../../rules/28-billing-integrity-and-api-contracts.md),
  [rule 46](../../rules/46-token-quota-enforcement-and-window-integrity.md),
  [rule 50](../../rules/50-agentic-research-loop-and-narration.md),
  [rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md),
  [rule 71](../../rules/71-admins-choose-models-from-the-shared-picker.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).

## Context

ADR-253 built the job engine (what exists today, checked 2026-12-13): database leases, resume, cancel, back-off,
`/deep-research` page, admin card. It was designed as a free, page-only, Free-plan-excluded feature whose queries are
written by code. The owner asked for something larger: a **Deep research** entry in the research dropdown on every
surface that has it, runs of many searches in many languages, a long cited report, a monthly allowance per plan and a
price above it. Five of ADR-253's decisions are the opposite of that, so they are replaced on purpose here and not
worked around.

What exists today and is reused: the lease-based engine, `FetchService`, the platform registry and readers
(ADR-225, ADR-275), validation (ADR-243, ADR-252), the research cost ledger (ADR-248), the fixed-price wallet charge
(`FIXED_PRICE_SURFACES` in auth-service credit constants, used by Live and Highlight), plan columns on `Plan`, and the
separate-worker-container pattern of `highlight-worker`. What does not exist: the dropdown value, a chat route that
starts a job, a consumer that writes a finished job into a chat, a Free-plan path (today `DEEP_JOB_BLOCKED_PLANS` is
`free`), a per-plan count on the plan row, a charge, and a worker container for research jobs.

## Decision

### 1. One feature, one name, two doors (replaces ADR-253 section 1)

1. **Deep research is a value of the research mode** (the sixth dropdown entry, after the five that exist) and the
   same job the `/deep-research` page starts. One name, translated, for the mode, the page and the jobs.
2. **A person starts a job**, in one of two ways: the Deep research page, or a chat message sent while Deep research is
   picked in the dropdown. **A model, a tool call, AUTO and the Threads article generator can never start one.** AUTO
   may show a "Run Deep research on this?" button; only the user's click starts it. The chat route is internal
   (service token) and carries the user's own id; the user's message id is its idempotency key (`chat:<messageId>`), so
   a retry never makes a second job or a second charge.
3. **Every surface that has the dropdown gets the entry at launch**, with no "coming soon" entry (rule 59; one row per
   surface in the chat surface parity map). The coding agent in the VS Code extension has its own list and is out of
   scope.
4. **A job started in chat is also a job on the page**, from the moment it starts, with a link back to the chat. Its
   result is saved on the job and written into the chat message.

### 2. Plans, allowance and the paid job (replaces ADR-253 section 2 and its cost section)

1. **Free is allowed.** The allowance is a plan column, `deepResearchJobsPerMonth` (empty means unlimited, 0 means off)
   and a job size per plan (`STANDARD` or `LARGE`), edited in the admin plan form and seeded by an additive migration.
   Seeded values: Free 5, then 10, 15, 20, 25 and 30 for the next five plans in plan order, Unlimited with no cap.
   Standard size for Free to Pro, Large for Team, Scale and Unlimited. All are plan settings the owner can edit; the
   retired `research_job_plan_limits.monthlyJobs` keeps only the per-plan size bounds.
2. **Free guard:** a verified email and an account at least 24 hours old (an admin setting). A trial user gets the
   Free number, not the trialled plan's. Admin and Unlimited are exempt from the count.
3. **Count, charge and refund rules (money, rules 28 and 46):**
   - The monthly count and the dollar are **reserved at admission, consumed once the job's first search was sent, and
     released** otherwise. Cancelling before the first search is free.
   - A job that ends `FAILED`, or that delivers no report at all, releases the count and the dollar (a refund is the
     release). A partial report counts. A job that ends as `COMPLETED_PARTIAL` after searching counts.
   - Admission, consume and release are idempotent on the request id and are owned by auth-service, in BigInt
     micro-USD, per UTC month. A retry answers the same decision and never holds twice.
4. **Above the allowance a job costs a fixed price** (admin setting, default one US dollar), charged from the user's
   credit through a new fixed-price surface `DEEP_RESEARCH`: held at admission, committed at delivery, released on
   failure. **The user is asked every time** ("this costs $1.00 from your credit"); there is no stored consent. With
   no credit and no allowance left the request is refused with the plain sentence "you have no credit or monthly
   limit" and a top-up link.
5. **Before the user decides,** the dropdown entry, the AUTO suggestion and the page form show that a job uses one of
   the monthly jobs and how many are left, or that the next one is paid.
6. The in-app plan page and the public pricing page draw the allowance line from the live plan catalogue; no number is
   written into marketing copy.

### 3. The job pipeline: plan, discover, select fairly, read, note, fill gaps, write (replaces ADR-253 sections 9 and 10)

1. **A model plans, code vets.** A model reads the user's topic only (never page text) and writes sub-questions,
   queries, the languages to search and the countries involved. Code vets every query (length, no URL, no operator it
   did not add, no run of the user's private text); page text may still add at most one word. If the planner fails, the
   code-written queries of ADR-253 are the fallback. A planner and a notes model are admin roles picked with the shared
   `ModelPicker` (rule 71).
2. **Searches go to every enabled search provider row** ([ADR-308](adr-308-search-providers-are-data.md)), not only the
   free expansion providers. Google reaches a job through the cheap results API rows and many query variants at a few
   result pages each, inside a per-job and a per-day money cap. SerpAPI is asked only for engines no other row has. The
   rule "a rate limit backs off, never stops" and the per-provider breaker stay.
3. **Discovery is fair.** One ranked pool, then quotas per site, source type, language, and **rank depth** (a reserved
   share of reads goes to results beyond the first page and to sites not seen before). Copies of one wire story count
   once. A failed page is **replaced** by the next candidate of the same kind.
4. **Our own server reads first,** through `FetchService` only; a paid vendor is asked after it, inside the cap
   ([ADR-309](adr-309-research-may-ask-a-paid-vendor-for-public-content.md)).
5. **Notes by a platform model, report by the user's model.** A cheap platform model writes short notes per studied
   page, page text fenced as hostile input. The final answer is written from those notes by the **user's chosen chat
   model** (section 5).
6. **The funnel is bounded and every number is a setting** (rule 76). The ADR-253 hard ceilings (1,000 searches, 300
   pages, 180 minutes, 5 pages per site, 40 sources in the result) are raised to a funnel of result links seen, pages
   opened, pages studied and sources cited, with a code ceiling and a per-plan default for each; the size is
   per plan. A job that reaches its money cap stops searching and writes from what it has.
7. **Job statuses:** `QUEUED`, `RUNNING`, `WRITING`, `COMPLETED`, `COMPLETED_PARTIAL`, `CANCELLED`, `FAILED`.
   `FAILED` means an internal error with nothing collected; the job as a whole never fails because pages failed.
   Each stage has a time budget and a fallback.
8. **The job tells the truth about its own counts** (rule 41) ("read N pages, M could not be opened"). Internal
   success measures live on an admin-only dashboard and are never shown to users or promised publicly.

### 4. A worker container and a kill switch (replaces "jobs run inside the API process")

1. **A `research-worker` container**, the same image as research-service with a role variable (the
   `highlight-worker` pattern), runs the jobs; the API process stops running them. It starts at 1 CPU, 2 GB and one job
   at a time; the three numbers, the fetches in flight, the per-site delay, the share of reads allowed to use the
   headless browser and the bandwidth per job are admin settings. The queue is the existing database lease (no new
   queue technology): one active job per user, oldest first, a small weight for paid plans. A waiting user sees the
   queue position.
2. **Back-pressure,** not failure: when the worker's memory or the host load is high, slices slow down.
3. **A clean shutdown gives a job back** (ADR-253 listed this as missing).
4. **Registered everywhere a new service is** ([`skills/add-a-new-service.md`](../../skills/add-a-new-service.md)):
   every compose file, both installers, env docs, health, CI, Dependabot and the maps. No public port.
5. **Kill switch.** The existing database main switch (off by default) turns everything user-visible off without a
   deploy, and a second platform kill switch stops new admissions while letting running jobs finish or be cancelled.
   The platform daily job cap and the monthly money cap (both exist) stay.
6. **Launch gate:** every country in the source catalogue is filled and tested before any user sees the feature, then
   all plans at once behind the switch. The code ships dark before that.

   _As launched (noted 2026-12-24):_ the feature opened on 2026-12-18 with all 193 countries present and each holding
   at least 10 domains, but 90 of them still below the 35-domain target
   ([coverage count](../../context/deep-research-coverage.md)). No written waiver of this gate was found.

### 5. The report is written by the user's chat model, and it counts against the user's limits

1. When the sources and notes are ready, research-service publishes `research.deep_job.sources_ready` (ids and counters
   only, never a topic, query or page text). chat-service consumes it, reads the job's evidence over an internal route,
   and runs the **user's chosen chat model** over the notes, **section by section** so one model answer is not the limit,
   through the normal token chokepoint. The text is written in the user's language; **citations are owned by code** and
   a citation of a source that was not collected is dropped. A job started from the page with no model picked uses the
   user's default model.
2. **The job enters a `WRITING` status** (stage `WRITING`) from sources-ready until the write-back arrives.
3. **The report counts against the user's normal daily and monthly AI limits;** the searching, page reading and notes are
   platform cost covered by the job count or the dollar. Before a job starts, if the user's remaining tokens cannot
   cover the report, the user is told and offered a smaller report or another model; a job that cannot be written is
   never started.
4. **Weak-model warning** before the start (small context window, small output limit, slow streaming).
5. **Fallback chain:** if the chosen model fails, the router's fallback model writes the **full** report; if that fails
   too, the job ends `COMPLETED_PARTIAL` with the organised source list and the notes. If no write-back arrives within a
   settings window, the worker ends the job the same way. A short version only on request (a "Summarize" button).
6. The report is saved on the job (the page shows it) and filled into the chat message; the finished event is
   idempotent and a notification is sent (already built, ADR-281).

### 6. Data, events, sources and the rest

1. Additive migrations only: new nullable columns and new tables; existing plan rows and existing provider rows are
   never rewritten; each slice reverts without a data fix.
2. The jobs page gets a table with page sizes 10, 25, 50 and 100, Postgres full-text and typo-tolerant search (the
   Threads Board pattern), filters, detail, export and delete. No search server is added.
3. A source catalogue as data (domain, country, languages, type, ownership label shown to the reader with its named
   source, read route, last probe result). It includes independent, exile and opposition outlets from every side; it
   leaves out only child abuse material, terror propaganda sites, malware and scam sites. A label is left empty when
   unsure and an admin can correct it.
4. The retention of job text is a setting; only excerpts and notes are stored, never raw pages.
5. A public marketing page and teasers ship in the same release as the user-visible feature (rule 66), in 13
   languages, with no internal detail, no provider names and no plan numbers except from the live catalogue.

## Privacy and terms (added 2026-12-18)

**What we keep, and for whom.**

1. A job stores the user's question and user id, the plan, short **excerpts and notes** with the link of each source, and
   the report. Never raw pages, never a whole profile. The retention is a setting (raise-only, at most 90 days) and the
   job, its excerpts and its notes go with the job, with the account (the `user.deleted` consumer) and at retention.
   **Amended 2026-12-30:** the owner's delete and retention remove every text, source and note, but the row stays as the money
   record (user id, plan, status, counters, cost, price, whether a report existed). Only an account deletion removes the row.
2. Posts and pages by real people are personal data of people who are not our users. They enter a job only as short
   excerpts with their link, because the source is the reader's way to check a claim and to see who wrote it.
3. A vendor (ADR-308, ADR-309) receives only the search words or one public link. Never a user id, an email address or a
   name. The mapped reply is hostile text and is size-capped and schema-checked before use.

**Removal, built.** A person or a site owner writes to the company's public address with the subject "Removal request"
(the last section of the public page "How we read the web", in all 13 languages; the same address as the general
contact, never a second mailbox). An administrator then blocks the domain on the research platforms page (Blocked from
all reading). That one action: refuses the domain and every subdomain in every reader at once (the shared domain policy
every fetch, media download and search result goes through; other containers follow within 30 seconds), switches off its
catalogue rows (never deleting them), drops the cached page text of it, and writes an audit line (who, which domain,
how many rows and pages). Lifting a block is audited too and does not switch catalogue rows back on.

**Removal, not built.** Excerpts already stored inside a finished job are not searched by domain; they leave with the job
(retention, the owner deleting it, or account deletion). A per-domain purge of finished jobs is a decision for the owner,
because it edits reports their owners wrote.

**Terms.**

1. The reader names itself **ClawAI-ResearchBot**, reads `robots.txt` before a page and does not open what it disallows.
   The one exception is a single link a user hands over, and that is read as one page with a per-site speed limit.
2. Public pages only: no login, no use of anyone's account, no way around a paywall or a captcha.
3. A site's own terms and a vendor's terms bind us as a customer; the owner accepted that exposure in writing on
   2026-12-13 (ADR-309 item 7). A vendor change of price, availability or terms is a priority or switch-off decision,
   never a silent one.
4. The catalogue-wide probe is polite by construction: it goes through the same fetch path (robots.txt, SSRF checks, per
   site pacing, the block list), visits few sites at once, pauses between batches, is bounded per run and per site, and
   runs only in the worker. All of its numbers are registry settings. The nightly probe is off by default.
5. Nothing public says the feature is available. The public pages describe the reader and the rules, and the feature
   stays switched off for everyone until the launch gate (this ADR, Consequences).

## Rejected

- **Leave ADR-253 as it is and add a second job type.** Two jobs under one name, two engines, two switches.
- **Let AUTO or a model start a job.** A paid, long job started without a click is a billing incident waiting to happen.
- **The platform's model writes the report.** The owner chose the user's model; the cost is then the user's normal limits.
- **A new queue technology.** The database lease already does it.
- **Charging the dollar before the first search.** A user who cancels at once would pay for nothing; consume happens at
  the first search, which is when platform cost starts.
- **Ten thousand page reads per job.** Not affordable at the price; the bounded funnel replaces it.

## Consequences

- ADR-253 stays the reference for the engine; its sections 1, 2, 9, 10 and cost section carry a "partly superseded"
  banner pointing here.
- Many new numbers appear; each is a registry setting with a seeded default (rule 76).
- Chat-service gains a consumer, a message type and a start route; billing-threat-model and the PAYG rule get a note for
  the new surface.
- Launch is far: every country filled and tested, a measured cost table from real jobs, and the owner's go-ahead for any
  production spend. Until then the feature is off for everyone.
- Reports will be uneven across user models; the notes step, the warning and the fallback chain are the mitigation.
- The VS Code coding agent, Live, Highlight and the Threads article generator are out of scope.

## Addendum 2026-12-17: report fallback, language, length, smaller report

- When the chosen model and the fallback both fail, the chat message gets the organised source list (PARTIAL, `sources-only`); the job is released because `settlementOf` consumes only a written `reportMarkdown`.
- The report language is the user's message language; an explicit request wins; the card language beats the planner's.
- Report length follows the plan size (settings, 2,000 to 6,000 words). When the allowance cannot fit it, the preflight offers a smaller report and other models (`smallerReport`, `options`), chosen by the user before the start.
- Update 2026-12-18: the start also refuses (429 `DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED`) when the writer model's free credit-model requests or credit are already used up, before any search; a job counts once its first search is sent, so a refusal here counts nothing. An unreadable wallet does not block the start.
- Narration uses stage keys, never model text. `DeepResearchEvidence` gained `size`.

## Addendum 2026-12-18 - starting bounds and the time limit

A job starts from the registry defaults `research.deepAdmission.defaultMaxQueries`, `defaultMaxPages` and `defaultMaxMinutes` for every number the caller did not name (all chat starts, and the page left as is); the size, platform and plan bounds still lower them and a page user may raise a number up to the plan maximum. The job time limit counts the NOTES and GAPS steps; NOTES may use at most the time left plus `research.deepNotes.timeGraceSeconds`, and a job out of time starts no new gap round. See `docs/04-backend/service-guide-research.md`, update 2026-12-18. A job that bought a budget (ADR-311) ignores the defaults and runs to the size and plan maxima until its money cap stops it.
