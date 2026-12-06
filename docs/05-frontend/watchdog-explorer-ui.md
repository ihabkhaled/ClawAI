# Watchdog explorer UI (`/admin/security/watchdog`)

Front end of the watchdog v2 contract (`GET /api/v1/admin/watchdog/{events,heartbeats,heartbeats/history,insights,actions}`).
There is no Elasticsearch: search, facets and insights are MongoDB indexes and aggregation in the service; this page only
sends a query and draws the answer.

## What the page shows

| Section                         | Data                                                      | Notes                                                                                           |
| ------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Watcher status, tab **Current** | `heartbeats` (12 domains, `fail2ban` and `host` included) | status word + severity class word + reason code + message; `intervalSeconds` printed when known |
| Watcher status, tab **History** | `heartbeats/history`                                      | search, severity / domain / state filters, date range, sort, paging                             |
| Alerts                          | `alerts` (unchanged)                                      |                                                                                                 |
| **Events**                      | `events`                                                  | columns time, severity, domain, source, kind, summary; a row expands to its evidence            |
| **Insights**                    | `insights?window=24h                                      | 7d                                                                                              | 30d` | severity totals, CSS bar chart, anomalies, top sources / kinds / domains; a top value becomes the events filter |
| Recent actions                  | `actions`                                                 | row also shows `source` (auto-action, fail2ban, host) and `target` (for example the banned IP)  |

## State lives in the URL

One shared URL, `router.replace` (typing in a filter must not fill the Back button), `scroll: false`.
Events use the prefix `ev_`, history `hb_`: `ev_q`, `ev_sev`, `ev_dom`, `ev_src`, `ev_kind`, `ev_from`, `ev_to`,
`ev_sort`, `ev_order`, `ev_page`, `ev_size`. Lists are comma separated. Also `view=current|history` and `win=24h|7d|30d`.
Defaults are never written, so a clean URL is a clean view. Unreadable values fall back to the default
(`utilities/watchdog-explorer-url.utility.ts`, round trip tested). The search box is debounced 300 ms
(`use-watchdog-search-input.ts`); any filter change returns to page 1.

## Layers

- Enums: `watchdog-explorer-severity`, `watchdog-filter-field`, `watchdog-insights-window`, `watchdog-sort-field`, `watchdog-sort-order`, `watchdog-table-kind`, `watchdog-heartbeat-view`.
- Constants: `constants/watchdog-explorer.constants.ts` (page sizes 10/25/50/100, debounce, evidence limit, class strings of the card layout).
- Types: `types/watchdog-explorer.types.ts`; copy type `types/watchdog-explorer-i18n.types.ts`.
- Repository: `listWatchdogEvents`, `listWatchdogHeartbeatHistory`, `getWatchdogInsights` (a thin answer is defaulted, never crashes a table).
- Query keys: `queryKeys.watchdogEvents`, `watchdogHeartbeatHistory`, `watchdogInsights`. Lists use `placeholderData: keepPreviousData`, so paging never flashes.
- Hooks (`hooks/admin/`): `use-watchdog-url-params`, `use-watchdog-table-url-state`, `use-watchdog-table-controls`, `use-watchdog-events-table`, `use-watchdog-history-table`, `use-watchdog-insights`, composed by `use-watchdog-explorer` into `useAdminSecurityWatchdogPage`.
- Components: `components/admin/watchdog/` (`watchdog-table-section`, `-toolbar`, `-pager`, `-events-table`, `-event-row`, `-history-table`, `-current-heartbeats-table`, `-insights-panel`, `-insights-chart`, `-top-list`, `-severity-pill`, `-sort-header`, `-facet-filter`).

## Mobile, RTL, accessibility

- One markup, two layouts: a real `<table>` on a pointer device; under `touch:` (phone, also landscape) the table, rows and cells are blocks and each cell prints its column name from `data-label`, so a row reads as a stacked card and never scrolls sideways. Sorting on touch uses toggle buttons in the toolbar because the header is hidden.
- Logical properties only (`ps-`, `me-`, `start-`), `rtl:rotate-180` on chevrons, `dir="auto"` on text that comes from logs.
- Colour is never the only signal: severity pills print the class word (critical also gets a ring and capitals), the status dot always has its word.
- Filters are native `<details>` with labelled checkboxes; sort headers are buttons with `aria-sort`; the page-size and window choices are `aria-pressed` buttons; the range text is `aria-live`.

## Evidence is untrusted text

The service defangs evidence; the page still renders it only as a text node inside `<pre dir="ltr">` and cuts it to
4000 characters with a visible note. No `dangerouslySetInnerHTML`, no links made from evidence.

## Known limits

- Insights chart is plain CSS (no chart library exists in the app, none was added).
- The history query runs while the other tab is open (the tab content is not mounted, the query is). It is one small request every 10 s.
- Written against the contract before the backend landed; mocked in tests. A live check needs an admin session.
