# Deep research in the chat (frontend)

Frontend half of ADR-307. The mode, its admission and the report writing are backend work (slices `dr-allowance`,
`dr-admission`, `dr-chat-mode`); this page is what the browser does with them.

## What the user sees

1. **Dropdown entry.** "Deep research" is the sixth and last entry of the research dropdown (`ComposerResearchPanel`, the one
   dropdown on every surface; the old select `ResearchToggle` had no importer and was removed). Beside it: "3 of 5 left this month", "$1.00 each" once the count is used,
   or why it is not available. Switched off, unreadable or on an old server: no entry and no request (an admin still sees the page entry, see "Admin preview" below). Which surfaces offer it
   is one table, `DEEP_RESEARCH_SURFACE_SUPPORT`; see `context/chat-surface-parity-map.md`.
2. **The box before sending** (`DeepResearchGateDialog`, lazy). On Send the guard asks `POST /deep-research/preflight` for the
   picked model (AUTO has no picked model: no call; a failed call never blocks) and builds the box with `buildDeepResearchGate`:
   warnings for a small context, a small output limit or unknown limits, a warning when the remaining AI allowance cannot cover a
   report, the paid confirmation every time the monthly count is used ("This one costs $1.00 from your credit", price from the
   server), and the refusal with the top-up link when there is no credit and no count. Nothing to say: the message goes out at
   once. A second press while the check runs is ignored. After one Deep research send the composer returns to AUTO. AUTO's
   suggestion carries the server's own check (`deepResearchSuggestion.preflight`, the model that would write): the box uses it
   without asking again and sends that model. The box also says the words of the report (`reportWords`), warns for
   `SLOW_STREAMING`, and when the full report does not fit the allowance it adds "Write a smaller report (about N words)"
   only when `smallerReport.fits` (the send then carries `smallerReport: true`) and up to three other writer models from
   `options.otherModels` as one-click choices (the send then carries that model). Other models are not offered on Compare and
   the labs, whose models are the surface's own. Open: the 429 `DEEP_RESEARCH_ALLOWANCE_TOO_SMALL` carries the same fields,
   but the screen still shows only its text; it does not reopen the box from the refusal. The no-credit refusal links to `/plan?topup=open`, which opens the top-up dialog.
   **Writer allowance used up (2026-12-18):** a start whose writer model has no free credit-model requests or credit left is refused with `DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED` before any search; the page start dialog (`deepResearchRefusalKey` now also reads the chat error table) and the chat both show `deepResearchChat.errors.writerAllowanceExhausted` in all 13 languages. Nothing is spent and no job is counted.
   **Focus:** once Deep research is picked, the panel shows the optional focus box (same words and 300-character cap as the
   page form, `deepFocusOf` trims it); the send carries `focus`. chat-service (slice fin-report-fallback) takes `focus` and `smallerReport` on every send.
   **The card** reads `metadata.deepResearch`: `narration` (a `deepResearch.stage.*` key with optional `done` and `total`, mapped
   by `DEEP_RESEARCH_NARRATION_KEYS`) is the progress line; `partialReason: 'sources-only'` shows "No model could write the
   report ... not counted and you were not charged" and no Summarize; "could not be opened" uses the job's `pagesFailed` when
   the server sends it. Only a page that was tried and failed (`failureCode` set) says so, on the card and on the job page;
   a link the job never tried stays in the source list, labelled by how it is known (search snippet).
   A Compare or lab card whose models could not be asked is stored the same way (`partialReason: 'sources-only'`), so it shows the same "not counted" line and its job is refunded (2026-12-18).
3. **AUTO's suggestion** (`DeepResearchSuggestionCard`, lazy): "Run Deep research on this?", how many are left and that it uses
   one. Nothing starts without the click. The message carries only `{ suggested: true }`, so the click reads the user message
   just before it (`GET /chat-messages/thread/:id?before=<id>`) and sends that as the question through the same box.
4. **Progress card** (`DeepResearchProgressCard`): stage, counters, place in line while waiting, Cancel with a confirmation (before the report is written), Stop writing (while it is written: finished sections stay and the
   report is marked partial), "you can leave, we will notify you", link to the Deep research page, and the cancelled / failed end states.
5. **Report** (`DeepResearchReportCard` above the message text, which the existing markdown renderer draws, with Copy and
   export): partial notice, coverage line (searched, links seen, read, read another way, could not be opened), Summarize (`POST /deep-research/messages/:id/summary`, a new message in the thread), sources with who stands behind them and how they were read. An unknown
   owner is never shown as a claim.

## How it is wired

- The thread message carries `metadata.type = 'deep_research'` and `metadata.deepResearch.jobId` (also `state`, `sectionsDone`,
  `sectionsTotal`, `partialReason`); `MessageBubble` hands it to `DeepResearchBubbleLazy`. The job is read from
  `GET /research/deep/jobs/:id`, so a reload or another device shows the same card.
- `useDeepResearchJob` asks again only while the tab is visible and the job is not over (`deepCardPollDelay`). When the job
  ends it reads the thread's messages and the allowance again.
- One rule for the card, the job page and the jobs list (`utilities/deep-research-status.utility.ts`, `deepJobPollDelayMs`):
  - Over = `COMPLETED`, `COMPLETED_PARTIAL`, `CANCELLED`, `FAILED`, or an unknown status that carries `finishedAt`.
  - Working (including `EXTENDING` and unknown statuses) is asked every 4 s, for 25 hours from `createdAt`.
  - Waiting (`PAUSED_BUDGET`, `PAUSED_OWNER`, `WAITING_REMOTE`) is asked every 30 s, until `pause.deadlineAt` plus one hour.
  - A deadline only moves the bound later. After the job goes on, it is asked for 25 hours from that deadline.
  - Ceiling: nothing is asked about past 7 days after `createdAt`, whatever deadline is sent, so polling always ends.
  - Cost: a visible tab asks about a waiting job at most every 30 s until the bound. The list runs at its busiest row's
    pace: 4 s while any row works, 30 s when the only live rows are waiting.
  - In numbers, per open tab: a day-long pause is about 3,000 requests; the worst case, a far deadline held to the
    7-day ceiling, is about 20,000. A hidden tab does not ask.
- The web reads statuses the server does not write yet, so it ships first. A waiting job shows its status, the line for
  `pause.reason` and its counters; it gets no new button. An unknown status reads "Working"; an unknown reason reads "Working", and no reason shows no line.
- The status filter offers only the statuses the list route accepts (`DEEP_RESEARCH_FILTER_STATUSES`).
- What the server owes these readers: `pause { reason, deadlineAt }` on the job view (reason `BUDGET_REACHED`, `OWNER`, `CONSENT`,
  `PROVIDER_OUTAGE` or `BUSY`), and the last `deadlineAt` kept after the job goes on, so a job older than a day is still asked about.
- Send: `POST /chat-messages` with `researchMode: 'DEEP_RESEARCH'` and a `clientRequestId` (a UUID made once per press of Send,
  kept for the consent retry). After the paid confirmation it also sends `confirmedPaid: true` and `confirmedPriceMicroUsd`, the
  price the user saw. Every `DEEP_RESEARCH_*` refusal code has words in 13 languages (`DEEP_RESEARCH_ERROR_KEYS`, one list for
  chat-service and research-service codes, shared with the jobs page through `resolveApiErrorMessage`); a refusal also reads the
  allowance again.
- The send guard reads the eligibility answer the dropdown already fetched (cache only); a composer that never offered the
  entry asks nothing.
- Words: `lib/i18n/locales/deep-research-chat/<locale>.ts` (13 languages, namespace `deepResearchChat`). No provider, vendor,
  funnel or internal target in any string; `deep-research-chat-translations.test.ts` checks.

## Contract (read from the built `dr-chat-mode` and `dr-admission` trees)

- `GET /research/deep/eligibility`: `allowance` (shared `DeepResearchAllowanceSnapshot`, or null when auth-service could not be asked:
  no entry then), `queueLength`, `running`.
  It also carries `caps` (the most a person may ask for) and `startCaps` (what a start with no typed numbers runs under:
  the registry start defaults, 150 searches, 100 pages, 30 minutes by default). The start card uses `startCaps` for the
  field placeholders, the "this job may run" line and the cost estimate; a typed number still goes up to `caps`. A bought
  budget ignores the start defaults (ADR-311): it runs to `caps` until its money cap stops it.
- `GET /research/deep/jobs/:id` (`DeepJobView` + detail): `status` (incl. `WRITING`, `COMPLETED_PARTIAL`), free-form `stage`,
  `queuePosition`, the counters, `languages`, and `sources[]` (`citationIndex`, nullable `ownershipLabel`, `readRoute`, `read`).
  There is no `coverage` object: `toDeepResearchChatJob` builds the coverage line from the counters and sources.
- chat-service: `POST /deep-research/preflight`, `POST /deep-research/messages/:id/stop`, `POST /deep-research/messages/:id/summary`.
  nginx has no `/api/v1/deep-research` location yet: the lead must route it to chat-service (infra, not in this slice).

## Tests

- Vitest: `deep-research-status.utility.test.ts` (poll bounds, unknown status), `use-deep-research-job-polling.test.tsx`,
  `deep-research-chat.utility.test.ts`, `deep-research-card.test.tsx`, `deep-research-gate.test.tsx`,
  `composer-research-panel-deep.test.tsx`, `use-deep-research-send-guard.test.tsx` (preflight, double press), `deep-research-chat-translations.test.ts`.
- Playwright with the network mocked: `apps/claw-frontend/tests/e2e/deep-research-chat.spec.ts` (send, consent, refusal, progress,
  finish, partial, cancel, phone layout). Needs a local stack (`ADMIN_EMAIL`, `ADMIN_PASSWORD`).

## Admin preview, the hub and the user's line (slice fin-admin-preview, 2026-12-17)

1. **Three states.** The main switch is Off, Admins only or Everyone (`DeepResearchAvailability`). Admins only: an admin sees and uses
   the sidebar entry, chat dropdown entry, page and jobs; everyone else gets today's hidden and refused behaviour. The server decides
   (`accessRefusalOf`); eligibility sends `availability` to admins only, so a non-admin never learns the state.
2. **An admin always finds it.** `useDeepResearchEntry()` keeps the sidebar entry for an admin while Off, with an "Off" mark
   (Admins only shows an "Admins" mark), and the page opens with `DeepResearchAdminNotice` and a link to the switch.
3. **The hub** `/research/deep-settings` (Research > Deep research settings, `RESEARCH_PROVIDERS_MANAGE`): the switch, job limits, the
   `deep_research.public` switch, a readiness list (keys stored, models set, worker alive, switch) and links with their state to the
   $1 price, research registry settings, the three model roles, vendor keys, source catalogue, dashboard and plans. Texts: `deepResearchHub` locale files.
4. **Registry scopes.** `/admin/settings/[scope]` shows `RegistrySettingsScopeNav`, so every scope the user may open is one click away.
5. **The user's own line.** `/settings` shows `DeepResearchSettingsCard` (jobs left and a link), only when the feature is offered.
6. The per-plan "Jobs per user each month" field is gone from the admin card; the API still accepts and ignores it.

## A job's money and decision deadline (reader only, 2026-12-30)

`DeepResearchMoneyBlock` sits on the chat progress card and the job page. It draws the server's optional `money` view
(`DeepResearchMoneyView`: limit, used, held, left, one line per priced part; charged and returned once settled) and, for a
job paused at its limit, the time an answer is needed by. The job page also names why a job is paused.

- No server sends `money` today, so nothing new shows. The reader ships before the writer.
- The browser computes no money. An unreadable total hides the whole block; a line with an unknown key is left out.
- The buttons below it are `DeepResearchPauseControls` (2026-12-31).

### Answering a job: add money, or finish now

- A job waiting at its limit shows an amount field with the server's smallest and largest top-up, and "finish now".
  A running job with an accepted limit that has searched can be finished too. Any other job draws nothing.
- The amount is typed in dollars; the button stays off outside the range. The request carries the pause id, its
  revision, the amount and the total the person saw, so an older screen is refused by the server.
- When nothing can be added (credit, daily limit, largest budget or number of top-ups), the card says so and keeps
  "finish now". "Finish now" asks for a yes first.
- Pausing a job is the owner pause below.

### What the two questions say about money

The finish question adds "used so far" and the most it can cost (the accepted limit). The cancel question adds what a
cancel costs and returns now (`money.cancelNow`, sent by the server for a running job). The browser computes nothing:
without the figures the questions stay as they were. A notice (`DEEP_RESEARCH_NEEDS_ANSWER`) opens the job's page.

## The owner's own pause (2026-12-31, off by default)

`DeepResearchOwnerPauseControls` sits on the chat progress card and the job page, and draws only what the server offers:
**Pause** (`canPause`), "pausing after the current step" (`pauseRequested`), and for `PAUSED_OWNER` the resume deadline,
**Resume** and **Finish now** (after a confirmation; hidden before the first search). Cancel is offered for a job its owner
paused, on both surfaces. A job that was paused is polled until `expiresAt`. Calls:
`deepResearchOwnerPauseRepository`. Texts: `deepResearchJobs.ownerPause` in 13 locales. The browser computes no money and
applies no rule.

**Change focus** (`DeepResearchRedirect`, job page only) opens when the job detail carries `redirect`: it shows the searches,
pages and minutes left, takes a new focus, and resumes. When the server asks for privacy consent the box asks for it and
sends again; a password or key in the text is refused. The chat card has no such button: it does not hold the topic and
questions the privacy check needs.

## Public launch (2026-12-18)

The marketing page `/features/deep-research` is public: `DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED` is true, so the page is in the sitemap, `llms.txt`, the feed, the footer and hreflang, and in `lighthouserc.json`. It still answers 404 when the plan catalogue carries no Deep research fields (live key `deep_research.public`). Plan numbers (Free is 2 a month) come from the catalogue, never from copy. The browser-lane build script no longer needs to flip the key.

## Buying one Deep research with a budget (ADR-311, 2026-12-18)

1. **The picker.** When the monthly count is used, the chat box and the page dialog show a budget picker instead of the flat price: range and start value from the server's budget terms (it opens on the lowest budget; the plan's per-job spending cap is never sent to a browser), the top cut at the person's credit. The text says a service fee applies to what is spent and shows no percentage. "Hold $X and start" sends the amount as the budget and as the price agreed to.
2. **Buy Deep research card** on /billing and /plan, next to the credit card: pick a budget, then "Choose a topic and start" opens `/deep-research?budget=<micro-USD>`; the dialog there starts at that value, and a start from that page opens the box (and sends the budget) even when included jobs are left, because a budget never takes an included slot (found by the live budget QA 2026-12-18: before, the pick was dropped and an included job ran). Hidden for administrators, an older server and when Deep research is off.
3. **No credit** (below the smallest budget): the existing "no credit or monthly limit" refusal with the top-up link, in chat and on the page.
4. **No spending cap on any customer screen** (2026-12-30): plan cards, the marketing page and the start form show no per-job money cap and no platform cost estimate. Only the admin plan form keeps the field.
5. A job that reaches its cap still delivers its report from what it found; the unused budget returns to credit when the job ends.

## Text review in 12 languages (2026-12-18)

Every Deep research string in ar, de, es, fa, fr, hi, it, ja, pt, ru, th and zh was read against the current English: the six `deep-research*` locale folders, the marketing page content, the plan and pricing rows, the refusal messages and the admin hub, plus the `research.deep*` and `auth.deepResearch*` setting texts in `registry-setting-text`. The feature has one name per language now, the setting `research.deepWorker.loadPausePercent` says the load is a percent of the cores of the whole host (not the worker container's CPU limit), and `DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED` says nothing was spent in every language. No text states the old Free 5 jobs: Free and trial are 2 a month ([plan numbers](../business/plan-allowances.md)).

Report retention has six admin settings, one per system plan (`auth.deepResearchRetentionDays<Plan>`), with admin text in 13 languages (2026-12-30).

## Start form limits and "Use in a new chat" (2026-12-30)

1. The limits sentence shows the typed number of searches when the server takes it (`plannedQueriesOf`), else the start
   default (`research.deepAdmission.defaultMaxQueries`, 150).
2. Unless the job is bought with a budget, the form also says it can stop earlier, at the spending limit of one job
   (`deepResearch.cost.spendStop`). No amount is shown: customers are sent none.
3. "Use in a new chat" creates the chat, attaches the sources in research-service and then calls
   `POST /deep-research/threads/:threadId/jobs/:jobId`, so the chat opens with the question and the report.

## Queue setting text (2026-12-30)

The admin settings for Deep research admission describe the first come, first served queue in 13 locales
([ADR-341](../13-adr/adr-341-deep-research-jobs-run-first-come-first-served-and-never-pay-for-each-others-wait.md)).

## Evidence hygiene setting text (2026-12-30)

Two research settings (copy overlap, searches held back for follow-ups) are described in 13 locales
([record](../changes/2026-12-30-deep-research-evidence-hygiene.md)).

The copy overlap setting now describes marking near copies as one origin (13 locales).

## Cancel rule wording (2026-12-30)

The public Deep research rules now say that a cancellation is not compensated: what is charged for work done is not
returned. 13 languages, `deep-research-rule-translations.ts`.

## Full price of the job itself (2026-12-31)

`deepResearchCancelKey` picks the cancel sentence from the full-price share: below 100% it says that the full price of the job itself
or of an option is charged past the share, also on a cancel. The rules box adds what the job's own price is. The money block says the same on each line
(`deepResearchJobs.money.jobChargedInFull` for the job itself, `chargedInFull` for an option). All of it stays silent until the server publishes the shares.
([record](../changes/2026-12-31-deep-research-full-price-of-the-job.md))

## Extras picker in the start page's consent box (2026-12-30)

1. When the box that buys a job with a budget opens, the page reads `GET /research/deep/quote`. A null quote, no
   options or a failed read shows nothing new and never blocks a start. Production answers null today.
2. With options, each is a checkbox with its name and price. Extras are paid inside the budget: the smallest budget
   is the quoted minimum plus the chosen prices, the largest is the quoted maximum, and an option that does not fit
   is disabled.
3. The chosen lines are sent with `POST /research/deep/jobs` exactly as quoted (`options`). A refused start reads the
   quote again.
4. The chat box has the same picker (see below).

## The quote decides the box (2026-12-31)

1. Before a Deep research send (chat, suggestion card, Compare, in-thread Compare, labs, message edit) and on the
   start page, the web reads `GET /research/deep/quote`.
2. A quote means the person pays from credit: the box shows the quoted range and suggestion, the options and how long
   the report is kept, and says nothing about monthly included jobs. It opens even when the old count has jobs left.
3. A refusal reason shows the top-up offer (no credit) or one sentence saying why nothing can start.
4. No quote and no reason (today's answer), or a failed read, changes nothing.
5. Chat sends carry the ticked lines as `deepResearchOptions`; chat-service passes them to research-service as
   `options`. No option is on sale yet.
6. Plan cards say "pay as you go from your credit" and the days reports are kept once the catalogue carries
   `deepResearchPayAsYouGo`; the admin plan form has the access switch and the retention days.
   ([record](../changes/2026-12-31-deep-research-start-card-and-plan-pages.md))

## Privacy step and voice start (2026-12-31, off until the server's `disclosureCheck` is true)

- `use-deep-research-disclosure.ts` checks the text before a start; `deep-research-disclosure-dialog.tsx` offers Edit,
  Remove these details and Send as written (absent for a password or key). The paid box sends the cleared request.
- `deep-research-voice-start.tsx` warns, records, reads the audio with `POST /files/transcribe-text` and appends the
  words to the question. It never starts a research.
- Every surface that starts a research has the privacy step, through `useDeepResearchSendGuard`: chat, the suggestion
  card, Compare, in-thread Compare, the labs and message edit. A new surface passes `guardedSend(run, { topic,
onRedacted })`; the type makes the subject required.
- `deep-research-withdraw-consent.tsx` (job page and chat card) shows while `consentActive` is true.
- Only the Deep research page has the voice start; elsewhere the words are checked when they are sent
  ([ADR-352](../13-adr/adr-352-deep-research-asks-before-sensitive-text-leaves.md)).

## Report versions, translation and export (2026-12-31, ADR-356)

On `/deep-research/[jobId]` a written report is drawn by `DeepResearchReportPanel` (`useDeepReport`):

- **Edit** opens the Markdown; Save makes a new version. A refused save keeps the draft. A version picker appears once
  there is more than the written one.
- **Language** (13 site languages) appears only while the server says translation is enabled; it is off by default.
  The page asks every few seconds, a bounded number of times. A failure shows the original and says so.
- **Download as** exports the text on screen. A report with no written text keeps the old view.
- The chat card is unchanged: it shows the report as written.

## Alert settings and watchdog job name (2026-12-31)

The settings screen names the four `research.deepAlerts.*` thresholds, and the watchdog operations screen lists the
`metric-alerts` job (ADR-353).

A signed-in reader of a shared link gets the same language choice (`use-shared-report-translation.ts`,
`deep-research-shared-report-body.tsx`): original by default, "show the original" as on a public Thread. Signed out, the
page offers sign-in instead and sends no translation request.

## Private share link (2026-12-31, ADR-355)

- Job page: `DeepResearchShareDialog` and `DeepResearchSharePanel` (`useDeepResearchShare`). The full address shows only
  right after it is made. The chat card has no share button; "open the job page" is the way there.
- Public page: `app/(shares)/shares/deep-research` (`DeepResearchSharedView`). The token is the `#fragment`. It is read with a
  bare `fetch` (no bearer token, no login redirect), every 10 s while the research runs and every 60 s after, so a
  stopped link clears an open page. Model text goes through `PublicMarkdownRenderer`,
  with `maxChars` set to `PUBLIC_REPORT_MAX_RENDER_CHARS` (400,000), so a long report is not cut at a chat message's 40,000.
- `/shares/*`: `noindex, nofollow, noarchive, nosnippet`, `private, no-store`, `no-referrer` (`proxy.ts`), and
  `AnalyticsHead` loads nothing there. The layout adds the full dictionary.
- The button shows only while `research.deepShare.enabled` is on, or where a link already exists (so it can be stopped).
- The public page says the text is AI-written, or "Edited by the person who shared it" once a version was saved; the
  dialog says it shows the question.
- While a link is live, the report editor and the dialog warn that saving publishes at once
  (`useDeepResearchShareOffered().isLive`).
- Copy: `deepResearchShare.*`, 13 locales.

## Advanced choices on the start page (2026-12-31)

`DeepResearchScopeFields` (collapsed): research languages and source dates, independent of the interface and report
language. Automatic sends nothing; "chosen" needs at least one language and custom dates need a start or an end, else
Start stays disabled (`startRequestOf`). When the chosen languages outnumber the searches of the job, a line says that some
languages will get none (`languageShortfallOf`); it does not block Start, compares searches and not money, and is on this
page only. The same fields are on every chat send; see below.

## Advanced choices on a chat send (2026-12-31)

`DeepResearchScopeFields` is also drawn in `ComposerResearchPanel` (under the focus box once Deep research is picked:
chat, in-thread Compare, Compare and the labs) and on the AUTO suggestion card. The choice travels as
`ResearchOptions.scope`, and the send carries `languageScope`, `researchLanguages`, `dateScope`, `dateFrom` and
`dateTo`; automatic sends none of them. Chosen languages with none ticked, or custom dates with no date, send nothing
and toast `deepResearch.scope.incomplete` (`useDeepResearchSendGuard`). Like the focus, the choice resets after a
normal-chat send and stays on a lab or Compare page.

## Deep research lease and report length (2026-12-31)

Admin settings text covers the paid search daily call cap. No screen changes its behaviour.
