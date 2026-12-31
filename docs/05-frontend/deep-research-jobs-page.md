# Deep research jobs page

Slice `dr-jobs-page`. Not live-tested yet (see the [QA record](../qa-evidence/2026-12-17-dr-jobs-page.md)).
Backend: [service guide, deep jobs](../04-backend/service-guide-research.md). The chat entry is a separate page of this
section, written by `dr-chat-ui`.

## Routes

| Route                    | What it is                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `/deep-research`         | The start form on top and the person's jobs in a table below                       |
| `/deep-research/[jobId]` | One job: report, sources by type and language, what could not be opened, chat link |

The side menu shows "Deep research" after Highlights only when the person's role has `RESEARCH_USE` and the
eligibility answer is not `SWITCHED_OFF`, `NOT_ON_PLAN` or `PLAN_UNREADABLE`.

## The table

- Shared `DataTable` and `Pagination`. Page sizes are 10, 25, 50, 100 for this table only (`pageSizeOptions`); the URL
  carries `page`, `limit`, `q`, `sort`, `order` and the filters, so a reload or a shared link keeps the view.
- Search is debounced (300 ms, at most 200 characters). With a search and no chosen sort the order is relevance.
- Filters: status, where it started, billing, language, date range, has a report.
- Polling only while a listed job is live and younger than 25 hours; a finished page is never asked again.
- Row actions: open, cancel (working jobs, after the same confirm box as the job page, `DeepResearchCancelDialog`), export Markdown or PDF (finished jobs with a report; the same export path
  as the chat's "Download as" menu: Markdown in the browser, PDF through the file service), delete after a confirm box.
- Empty, "nothing matches", loading and error states each have their own text.

## The job page (2026-12-31)

- After a cancel is accepted the badge reads "Cancelling" until the job is over, and no second cancel is offered.
- A job that ended without a written report has a list of its sources instead (`hasReport: false`). It is shown read-only:
  no edit, versions or translation, and `GET .../report` is not asked (it answers 409).
- When the text of some sources came with the search results, their number is shown apart, because they do not count
  towards the page limit.

## The start form

A start opens the new job's page. When a job is already running, the notice links to it. A number of searches outside
the allowed range shows the range under the field, so a disabled Start has a reason.

Report model through the shared `ModelPicker` ("my default model" is the picker's auto value, never a typed id), an
optional focus box (300 characters), and the allowance line (how many jobs are left this month). When the monthly
count is used up the job is paid from credit: a box shows the price the server served and asks every time; confirming
sends `confirmedPaid` with `confirmedPriceMicroUsd` equal to that price. There is no tick box any more
(`acknowledgeUsage` and `MONTHLY_JOBS_USED` are gone from the API). The words for the refusals are one table,
`DEEP_RESEARCH_REFUSAL_KEYS`, shared with the chat part.

## Words and layout

Copy is `lib/i18n/locales/deep-research-jobs/<locale>.ts` (13 languages, type `DeepResearchJobsTranslation`), registered
in the big locale files by one import and one key. Layout uses start/end classes, so Arabic and Persian mirror; the
table turns into cards on a phone.

## Files

`app/(portal)/deep-research/`, `components/research/deep/`, `hooks/research/use-deep-research-*.ts`,
`utilities/deep-research-jobs.utility.ts`, `utilities/deep-research-allowance.utility.ts`,
`constants/deep-research-jobs.constants.ts`, `types/deep-research-jobs.types.ts`. Tests:
`components/research/__tests__/`, `utilities/__tests__/deep-research-jobs.utility.test.ts`, and the committed Playwright
spec `tests/e2e/deep-research-jobs.spec.ts` (mocked `/research/deep/**`).

## Empty report and live translations (2026-12-30)

- A job with no report yet shows the text for its status (`deepJobEmptyReportKey`); "No report was
  written" is only for a job that has ended.
- The live modal re-checks the translation wait on its own clock (`use-live-translation-clock.ts`), so a
  card stops showing "Translating..." when the wait passes even if nothing else changes.

## Report retention (2026-12-31)

The job page shows "kept until" with the date, or "no automatic expiry". An expired report is refused by the server on
every surface. The menu entry stays for a person without a plan who still has a report (`hasHistory`).
