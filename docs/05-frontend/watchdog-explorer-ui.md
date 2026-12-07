# Watchdog UI (`/admin/security/watchdog`)

Front end of the watchdog contract (`/api/v1/admin/watchdog/*`). There is no Elasticsearch: search, facets and
insights are MongoDB queries in the service; the pages only send a query and draw the answer.

## Routes

One shared `layout.tsx` holds the header and a link tab bar (`aria-current="page"`, scrolls sideways on a phone,
follows the writing direction). Each route calls only its own hooks, so nothing else is fetched. The parent entry in
`ROUTE_PERMISSIONS`, the sidebar item and the breadcrumb match sub-paths by prefix.

| Route                  | Data                                    | Notes                                                                                              |
| ---------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/watchdog` (overview) | `heartbeats`, `events`, `alerts/search` | monitoring-gap notice, watcher counts, last-24h counts per verdict (links), open alerts, report    |
| `/watchdog/alerts`     | `alerts/search`, `POST alerts/:id/ack`  | search, severity / status / domain / verdict, acknowledged, dates, sort, paging, expandable detail |
| `/watchdog/events`     | `events`                                | verdict column, pill and filter; a row expands to its evidence                                     |
| `/watchdog/heartbeats` | `heartbeats`, `heartbeats/history`      | `?view=current\|history`; history is fetched only on its own view                                  |
| `/watchdog/insights`   | `insights?window=24h\|7d\|30d`          | the chart is a lazy chunk; a top value opens the events filtered to it, from the window start      |
| `/watchdog/actions`    | `actions/search`                        | search, domain / outcome filters, dates, order, paging                                             |

An empty alerts list never claims "all clear"; that sentence appears only on the overview, and only when every
watcher is known to be watching.

### Old links

The overview forwards a one-page link (`resolveWatchdogLegacyTarget`): `view=history` to heartbeats, `ev_*` to
events, `hb_*` to the history view, `view=current` to heartbeats, `win` to insights.

## Verdicts

`incident`, `attack`, `posture`, `operational`, `activity`. An unknown word is printed as it came.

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

## Known limits

- Insights chart is plain CSS (no chart library exists in the app, none was added).
- Written against the contract while the backend was being built; mocked in tests. A live check needs an admin session.
