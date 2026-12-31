# Watchdog UI (`/admin/security/watchdog`)

Front end of the watchdog contract (`/api/v1/admin/watchdog/*`). There is no Elasticsearch: search, facets and
insights are MongoDB queries in the service; the pages only send a query and draw the answer.

What each number means for the operator: [dashboard guide](watchdog-dashboard-guide.md).

## Routes

One shared `layout.tsx` holds the header and a link tab bar (`aria-current="page"`, scrolls sideways on a phone,
follows the writing direction). Each route calls only its own hooks, so nothing else is fetched. The parent entry in
`ROUTE_PERMISSIONS`, the sidebar item and the breadcrumb match sub-paths by prefix.

| Route                      | Data                                                         | Notes                                                                                             |
| -------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `/watchdog` (overview)     | `heartbeats`, `events`, `alerts/search`                      | monitoring-gap notice, watcher counts, last-24h counts per verdict (links), open alerts, report   |
| `/watchdog/dashboard`      | `dashboard?window=24h\|7d\|30d`                              | refetched every 60 s; the families chart is a lazy chunk                                          |
| `/watchdog/alerts`         | `alerts/search`, `POST alerts/:id/ack`, bulk ack             | search, severity / status / domain / verdict / outcome, acknowledged, dates, sort, paging, detail |
| `/watchdog/events`         | `events`                                                     | verdict column, pill and filter; a row expands to its evidence                                    |
| `/watchdog/heartbeats`     | `heartbeats`, `heartbeats/history`                           | `?view=current\|history`; history is fetched only on its own view                                 |
| `/watchdog/insights`       | `insights?window=24h\|7d\|30d`                               | the chart is a lazy chunk; a top value opens the events filtered to it, from the window start     |
| `/watchdog/actions`        | `actions/search`                                             | search, domain / outcome filters, dates, order, paging                                            |
| `/watchdog/suppressions`   | `suppressions`, `suppressions/:id/revoke`, `false-positives` | rule form, rule list (revoke asks first), false-positive report                                   |
| `/watchdog/addresses/[ip]` | `addresses/:ip`                                              | no tab; nothing is fetched when the segment is not an IP address                                  |

An empty alerts list never claims "all clear"; that sentence appears only on the overview, and only when every
watcher is known to be watching.

### Old links

The overview forwards a one-page link (`resolveWatchdogLegacyTarget`): `view=history` to heartbeats, `ev_*` to
events, `hb_*` to the history view, `view=current` to heartbeats, `win` to insights.

## Verdicts

`incident`, `attack`, `posture`, `operational`, `activity`. An unknown word is printed as it came.

## Attack outcomes

What the server answered to a hostile request: `refused-at-edge`, `rate-limited`, `refused`, `not-found`,
`redirected`, `served`, `server-error`, `unknown`.

- Alert rows and event rows (inside the verdict cell) carry an outcome pill: `served` is destructive, `server-error`
  and `unknown` are warnings, the rest are muted. No recorded outcome shows nothing, never a green "safe". A word the
  page does not know is printed as it came, as a warning.
- Alerts and events filter by outcome (`al_out`, `ev_out` in the URL, `outcome=a,b` to the API, `outcome` facet).
- The overview shows "Attacks refused" (the five no-content outcomes) and "Attacks served" for the last 24 hours, and
  "Needs review" (`server-error` + `unknown`) when it is not zero. Each links to the events with that filter. The counts
  come from the same one-row `events` request as the verdict counts.

## Alert detail

Expanding an alert calls `GET /admin/watchdog/alerts/:id` (only while open; loading, error and retry states). Sections:
who, what was requested, what happened (status, bytes, one sentence per outcome), history (from the list row, so it
shows even when the request fails), context (related counts, bans, earlier sign-in or admin access), and the service's
guidance (English, `dir="auto"`; only labels are translated). `evidence`, `guidance` and `context` may each be missing.

Under the meaning line in "What happened", one sentence says whose problem it is and what to do next, from
`getWatchdogNextStepKey(kind, outcome)`. It follows the result badge: a proven success is our system's problem, a failed
attempt needs no fix, and anything unproven (including an answered request) is settled by the app log.

Actions only copy or navigate: copy as JSON, open the events of the source, copy
`sudo fail2ban-client status claw-nginx-scan`, and copy a `grep` of the access log, which is offered only when the
source matches `^[0-9A-Fa-f:.]{3,45}$`. Path, user agent, referer and the raw log line are attacker-typed: text nodes
only, `break-all`, never links.

Code: `watchdog-attack.*` (constants, types), `watchdog-alert-normalise.utility.ts` (wire shape),
`use-watchdog-alert-detail`, copy in `lib/i18n/locales/watchdog-attack-translations.ts` (`adminWatchdog.attack.*`).

The response cleaner (`utilities/watchdog-alert-normalise.utility.ts`) copies only the fields it names. A new field on the
detail answer must be added there, or the panel silently drops it (the caught query and source timeline did, 2026-12-28).

## Dashboard

`/watchdog/dashboard`, top to bottom: needs attention, funnel, top attackers, attack families, hour of day (UTC), time to
acknowledge and self-test, and a "What the labels mean" disclosure for screens that cannot hover. The window is in the
URL. A failed load or refresh shows the error state, never old numbers; an answer with a missing part is treated as a
failure (`normaliseWatchdogDashboard`), so it cannot read as "nothing happened". Charts are plain CSS and every value is
also written as text.

Code: `watchdog-dashboard-*` components, `use-watchdog-dashboard(-page)`, `watchdog-dashboard.repository.ts`, copy in
`watchdog-dashboard-translations.ts` (`adminWatchdog.dashboard.*`).

## Campaigns

An alert with a `campaign` shows one summary line (requests, time span, paths, source addresses, probe family and CVE
ids) and, when expanded, the paths. The alerts page has two views, "Main list" and "Refused at edge"; the second is
`?noise=only` in the URL and switching goes back to page one.

## Triage

- An expanded alert has notes, snooze (1 h, 4 h, 24 h, 3 d, 7 d) and resolve (false positive or handled, reason
  required). Data: `GET alerts/:id/triage` and the three POSTs.
- The list has a "select all open alerts on this page" bar that calls `POST alerts-bulk-ack`. Only rows on screen can be
  selected, at most 200.
- The suppressions page creates a rule (kind, optional source and path prefix, reason, 1 to 90 days; the form starts at
  30), lists rules as Active, Expired or Revoked, and shows the false-positive report. It states that a rule never hides
  a served, server-error or unknown outcome.
- Controls are enabled with `Permission.ADMIN_SYSTEM_VIEW`, the same as acknowledge. The service itself requires the
  admin role.

Code: `watchdog-triage*` and `watchdog-suppression*`, `security-watchdog-triage.repository.ts`, copy in
`watchdog-triage-translations.ts` (`adminWatchdog.triage.*`).

## Address page

Reached from an expanded alert, an event row or a top attacker. A source that is not an IP address stays plain text.
Shows labels, location (or "no address database is installed"), activity, counts by alert kind and by outcome, bans and
the last 20 events. Copy: `watchdog-address-translations.ts` (`adminWatchdog.address.*`, which also holds the campaign
copy).

## Export

CSV or JSON on alerts, events, heartbeat history and actions, with the filters on screen (paging dropped); Markdown or
JSON incident report on the overview for 24h / 7d / 30d. `GET /admin/watchdog/export` is fetched as a blob through
`apiClient.getDownload` (Authorization header, never a token in a URL) and saved with `saveBlobDownload`.
`X-Watchdog-Export-Truncated: true` shows a notice. A `Content-Disposition` name that is not a bare file name is
replaced by `watchdog-<dataset>.<format>`. A cross-origin API (`NEXT_PUBLIC_API_URL`) must expose both headers.

## State lives in the URL

`router.replace` (typing in a filter must not fill the Back button), `scroll: false`. Prefixes: events `ev_`, history
`hb_`, alerts `al_`, actions `ac_`; then `q`, `sev`, `dom`, `src`, `kind`, `state`, `verdict`, `status`, `out`, `ack`,
`from`, `to`, `sort`, `order`, `page`, `size`. Lists are comma separated. Also `view`, `win` and `report` (report
window). `from` / `to` take a day or a UTC instant (the "last 24 hours" links use an instant; the date input shows
its day). Defaults are never written. Unreadable values fall back to the default. The search box is debounced 300 ms
and shows the syntax: words, `"phrase"`, `ip:`, `kind:`, `verdict:`, `-term`.

## Saved filters

Alerts and events have a collapsed "Saved filters" panel: save what is on screen under a name, apply it, delete it. A
saved filter is the table's URL query (search, filters, dates, sort, and for alerts the "Refused at edge" view); page
and page size are not saved. Applying goes to page one. Saving under an existing name replaces it; at most 20 per table.

They are kept in `localStorage` (`claw.watchdog.savedFilters.v1.al` / `.ev`), so they belong to the browser, not the
account, and anyone using that browser profile sees them. A stored query is read back through the URL parser, so an
edited value cannot set anything unknown. If the browser refuses to store, the panel says so.

Code: `watchdog-saved-filters.tsx`, `use-watchdog-saved-filters`, `watchdog-saved-filter.utility.ts`, copy in
`watchdog-saved-filter-translations.ts` (`adminWatchdog.savedFilters.*`).

## Layers

- Enums: `enums/watchdog-*.enum.ts`. Constants: `constants/watchdog-explorer.constants.ts`.
- Types: `types/watchdog-explorer.types.ts`, `types/security-watchdog.types.ts`; copy types `types/watchdog-*-i18n.types.ts`.
- Repository: `repositories/admin/security-watchdog.repository.ts` (a thin list answer is defaulted, never crashes).
- Hooks (`hooks/admin/`): one `use-watchdog-<route>-page` (or `-overview`) controller per route; the four lists share
  `use-watchdog-list-table` (URL state, query with `keepPreviousData`, export); `use-watchdog-nav` drives the tabs.
- Components: `components/admin/watchdog/`. Copy: `lib/i18n/locales/watchdog-pages-translations.ts` and the two
  older watchdog translation files.

## Mobile, RTL, accessibility

- Events and history are one `<table>`; under `touch:` rows become stacked cards that print the column name from
  `data-label`. Alerts and actions are lists, so their sort buttons are visible on every screen.
- Logical properties only, `rtl:rotate-180` on chevrons, `dir="auto"` on text that comes from logs.
- Colour is never the only signal: severity, verdict and status are always written as words.
- Filters are native `<details>` with labelled checkboxes; table sort headers are buttons with `aria-sort`; toggle
  groups use `aria-pressed`; the range and export notices are `aria-live`.

## Evidence is untrusted text

The service defangs evidence; the page still renders it only as a text node inside `<pre dir="ltr">` and cuts it to
4000 characters with a visible note. No `dangerouslySetInnerHTML`, no links made from evidence.

## Blocks and AI analysis (ADR-282)

- `/admin/security/watchdog/blocks`: the auto-block switch, warnings when the server cannot apply blocks, blocks active
  now (Unblock asks first) and the history, including confirmed attacks that were not blocked and why. Unblock also frees
  the accounts and devices, so an ended block keeps the button, and says until when, while its accounts are blocked.
- `/admin/security/watchdog/ai`: the AI switch, provider, model, the fixed call limits and recent analyses. There is
  no spend limit or price field ([ADR-290](../13-adr/adr-290-the-watchdogs-ai-analysis-uses-no-quota-and-only-the-watchdog-can-run-it.md)). A model the platform does not offer is refused on save.
- An expanded alert shows the stored "AI analysis" while AI is on. There is no button to run one.
- Code: `use-watchdog-blocks-page.ts`, `use-watchdog-ai-page.ts`, `use-watchdog-alert-ai.ts`,
  `security-watchdog-response.repository.ts`; strings in `watchdog-response-translations.ts` and
  `watchdog-ai-translations.ts`.

## Known limits

- Insights and dashboard charts are plain CSS (no chart library exists in the app, none was added).
- Unit tests mock the API. A live check needs an admin session.
