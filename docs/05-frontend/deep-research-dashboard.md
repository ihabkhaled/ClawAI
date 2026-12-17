# Deep research admin dashboard

Page: `/research/deep-dashboard` (sidebar: Research, then "Deep research dashboard"). Permission `RESEARCH_PROVIDERS_MANAGE` (`ROUTE_PERMISSIONS`, and the
server checks it again). Read only.

- **Parts** (`components/research/deep-dashboard/`): `deep-dashboard-view` (shell and window select), `-switches` (kill switch state, jobs today against the
  daily cap, month spend, queue, with a link to `/research/governance` where both are edited: one place stores them), `-measures` (K1-K3, partial and failed share,
  vendor spend today, window cost, refunds), `-breakdown` (jobs by status and plan, why pages failed, how pages were read), `-jobs` (all users' jobs: exact
  job id or user id search, status, plan and date filters, 10/25/50/100 per page).
- **Data**: `repositories/research/deep-research-dashboard.repository.ts` against `GET /research/deep/admin/dashboard` and `/jobs`; hooks
  `use-deep-research-dashboard` (refetch every minute) and `use-deep-research-dashboard-jobs` (filters apply on the Apply button, page 1 again).
- **Privacy**: the table shows ids, counters, codes and money only. The server sends no question, report or source of another user, so the screen has none to show.
- **States**: skeleton while loading, an error line with Retry (the table still works when the overview fails), an empty table message.
- **Texts**: `lib/i18n/locales/deep-research-dashboard/<locale>.ts`, all 13 languages, with a test that every key and placeholder exists in each. Numbers are in `<bdi>`,
  pager arrows mirror with `rtl:rotate-180`, colours use theme tokens (dark mode).

Update 2026-12-17: the switches card shows the three-state `availability` and its edit link goes to the hub `/research/deep-settings`.
