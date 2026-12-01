# QA evidence - screen quality (connector 403, screen specs, accessibility, release browser pass)

Batch: screen-quality
Date: 2026-11-30
Commits: (fill in after committing)
Verdict: PARTIAL

| Lane | What                                                                    | Status         | Evidence or reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L01  | Unit and integration tests (only the changed files)                     | PASS           | Linux dev image (host vitest is blocked, see Findings): 255 files, 1,750 of 1,753 passed. The other 3 come from the container and pass on rerun: editorial-class-vocabulary (2, 5 s timeout over the Windows mount; pass with a 90 s timeout) and highlight-clip-card download (7/7 with the container NEXT_PUBLIC_* unset). On the host before the block: `vitest related` for the connector fix, 414 files, 3,746 passed. New regression tests failed before their fix                                                                              |
| L02  | Typecheck, lint and build (touched workspaces)                          | PASS           | `typecheck-ts7.mjs --noEmit --incremental false`: exit 0 (includes tests/e2e); eslint on the changed source files: 0 errors. A production build was NOT run (CI builds)                                                                                                                                                                                                                                                                                                                                                                               |
| L03  | Manual API test (curl) with the log line proving the branch ran         | PASS           | through nginx on claw.local: GET /connectors?limit=1 is 403 for a throw-away USER and 200 for an administrator (first test of dashboard-connectors.spec.ts); 53 locked routes probed as USER with the status of every page GET (table below)                                                                                                                                                                                                                                                                                                          |
| L04  | Manual browser test (Playwright against the real UI) with screenshots   | PASS           | headless only: dashboard, feature-access states, admin screens, wizard, public pages, model pickers 66/66, research page 229/229, research governance 20/20, YouTube callback and admin setup. Screenshots in the session scratchpad                                                                                                                                                                                                                                                                                                                  |
| L05  | Automation e2e (a committed or existing spec was run)                   | PASS           | new specs on the final code: 27 tests, 23 passed, 4 skipped because another track left Highlight Studio switched off on the shared stack (included account, locked navigation, locked 390px drawer, new-highlight wizard). Those 4 passed earlier today with it open, before the last navigation and picker edits (dashboard-connectors 3, feature-access 8, admin-feature-screens 5, public-feature-pages-a11y 10, localized-navigation 1)                                                                                                           |
| L06  | RBAC across roles and plan tiers (admin, paid, FREE)                    | PASS           | throw-away accounts: plan includes, plan locks, plan hides, role denies, ordinary user, administrator. The UI route gate is OFF on language-prefixed addresses (open finding, owner decision)                                                                                                                                                                                                                                                                                                                                                         |
| L07  | Device matrix (3+ widths, both orientations, RTL)                       | PASS           | 390x844, 1280x900, 1440x900 across the specs; 844x390 landscape for the research page and governance; Arabic RTL for the research page, governance, pickers and YouTube admin. NOT covered: feature-access screens in landscape or RTL                                                                                                                                                                                                                                                                                                                |
| L08  | UAT (acceptance criteria walked as the user would)                      | PASS           | an ordinary user opens the dashboard with no 403 and three cards; each access state shows the right entry, button and reason; keyboard: the upgrade and create-Thread dialogs return focus                                                                                                                                                                                                                                                                                                                                                            |
| L09  | Product verification (it does what the owner asked, edge cases decided) | PASS           | both items done. Open decision, not changed: the UI route gate (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| L10  | Business verification (money, limits, copy and claims match the code)   | NOT_APPLICABLE | no price, limit, billing path or marketing claim changed; the pricing card change is keyboard access only                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| L11  | Regression (neighbouring features still work)                           | PASS           | the Linux run in L01 covers chat, admin, layout, UI primitives, dashboard, highlights and marketing components; the shared Dialog, Alert, Badge, Toast and ModelPicker changes run through it                                                                                                                                                                                                                                                                                                                                                         |
| L12  | Security (authz and IDOR, secrets, injection)                           | PASS           | `npm run security:check`: 7 PASS, 0 FAIL, 0 SKIPPED. A gitleaks hit on the new e2e helper (a storage-entry name, not a credential) was removed at the root, no allowlist change. The specs refuse a non-local host. Route-gate finding: see the table for what the server itself answers                                                                                                                                                                                                                                                              |
| L13  | Performance and accessibility                                           | PASS           | axe-core WCAG 2.x A and AA: 0 violations on every scanned screen after the fixes (public pages: 5 pages, 2 themes, desktop and phone). Lighthouse 13.4.1 desktop on the dev server, accessibility, best practices and SEO 1.00, performance 0.92 to 0.96: /en, /en/pricing, /en/threads/discover and the live-intelligence, threads, highlight-studio and research feature pages; research mobile performance 0.64 (dev build). Lighthouse ran before the picker and navigation edits, which no public page uses. No production-build performance run |
| L14  | i18n (13 locales, RTL)                                                  | NOT_APPLICABLE | no new user-facing string; RTL checked as listed in L07; the research page was checked in all 13 languages                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| L15  | Docs, knowledge delta and GitHub gates read                             | PASS           | frontend CLAUDE.md, docs/05-frontend/feature-access.md, docs/09-testing/e2e-testing-guide.md; open code-scanning, Dependabot and secret alerts: 0. knowledge:build is the lead step; CI not run (nothing committed)                                                                                                                                                                                                                                                                                                                                   |

## Findings

Fixed:

1. The dashboard and `useConnectors` asked `GET /connectors` without `ADMIN_CONNECTORS_MANAGE`: 403 in the console.
   Both queries are gated; the connector card is drawn only with the permission.
2. Contrast below AA: dashboard status pills (3.19:1), `Alert` titles (3.11:1 info), `Badge` success, warning and
   info (3.17:1).
3. Dashboard quick-action links had a name that left out visible text.
4. The toast close button had no name (critical).
5. A dialog opened by state dropped keyboard focus on close (every controlled `DialogContent`).
6. Two public scroll boxes could not be reached from the keyboard (plan card text, Live comparison table):
   `ScrollRegion`.
7. Shared model picker: the listbox had no name and held a focusable non-option.
8. On every `/<language>/` address the sidebar marked no entry, the group did not open, and the top-bar title and
   breadcrumbs did not match: `useAppPathname`.
9. `scripts/qa/live-research-page.mjs` clicked before hydration.

Open, not changed:

- **The UI route gate is off on every `/<language>/` address (owner decision).** `useRoutePermissionGuard` passes the
  raw `usePathname()` to `requiredRequirementForPath`. Broken since `6ebdb4e58` (2026-07-26, the localizing
  redirect); the guard dates from `0dc508160` and `6096c89fd` (May). Browser proof: a USER on `/en/connectors` got
  the screen, not "Access denied".
- One-line change in `hooks/auth/use-route-permission-guard.ts`: `const pathname = usePathname();` becomes
  `const pathname = useAppPathname();` (swap the import).
- Before switching it on: USER holds no `VIEW_DASHBOARD`, so `/dashboard` would say Access denied and the
  "Back to dashboard" buttons (`access-denied.tsx`, `feature-unavailable.tsx`) would lead there. The agent pages and
  Local Frontier would be hidden although the server answers a USER on their reads.
- Host vitest stopped working after the PC restart: Windows Application Control blocks
  `@rolldown/binding-win32-x64-msvc/*.node`. Not bypassed.
- For a role without the permission, `/connectors` and `/models` draw an empty list (no 403) while the gate is off.
- The dashboard quick actions "Manage Connectors" and "Routing Settings" are drawn for accounts that may not open
  them.
- `text-warning`, `text-success` and `text-info` used directly as small text elsewhere were not swept.
- Development console on the research governance page: "Encountered a script tag while rendering React component".
  Not investigated.
- The local stack has a plan with a junk name and a long description (local data, left as it was).

## Routes whose permission the local USER role lacks

Measured 2026-12-01 with a throw-away USER: page GET requests only. Writes were NOT probed, so "refused" or
"allowed" says nothing about POST, PATCH or DELETE.

| Route                             | Permission USER lacks             | Server answer to USER (page GETs)                                                                                    |
| --------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/admin/users`                    | ADMIN_USERS_MANAGE                | page shows its own Access denied                                                                                     |
| `/admin/feedback`                 | ADMIN_FEEDBACK_MANAGE             | refused (2 x 403)                                                                                                    |
| `/admin/plugins`                  | PLUGINS_ADMIN                     | refused (2 x 403)                                                                                                    |
| `/admin/ai-action-policies`       | ADMIN_WORKSPACE_AUTOMATION_MANAGE | refused (1 x 403)                                                                                                    |
| `/admin/suggestion-rules`         | ADMIN_WORKSPACE_AUTOMATION_MANAGE | refused (1 x 403)                                                                                                    |
| `/admin/webhook-deliveries`       | ADMIN_SYSTEM_VIEW                 | refused (1 x 403)                                                                                                    |
| `/admin/deployment`               | ADMIN_SYSTEM_VIEW                 | page shows its own Access denied                                                                                     |
| `/admin/security/sign-up`         | ADMIN_SYSTEM_VIEW                 | refused (2 x 403)                                                                                                    |
| `/admin/security/abuse`           | ADMIN_SYSTEM_VIEW                 | refused (1 x 403)                                                                                                    |
| `/admin/smart-router/model-costs` | ADMIN_MODELS_MANAGE               | refused (3 x 403)                                                                                                    |
| `/admin/smart-router`             | ADMIN_ROUTING_MANAGE              | refused (1 x 403)                                                                                                    |
| `/admin/refunds`                  | ADMIN_PLANS_MANAGE                | refused (1 x 403)                                                                                                    |
| `/admin/billing`                  | ADMIN_PLANS_MANAGE                | page shows its own Access denied                                                                                     |
| `/admin/live`                     | ADMIN_LIVE_MANAGE                 | refused (2 admin reads 403); only shared model catalog reads 200                                                     |
| `/admin/highlights`               | ADMIN_HIGHLIGHTS_MANAGE           | refused (4 admin reads 403); only shared model catalog reads 200                                                     |
| `/admin/payment-gateways`         | ADMIN_PLANS_MANAGE                | refused (1 x 403)                                                                                                    |
| `/admin/plans`                    | ADMIN_PLANS_MANAGE                | page shows its own Access denied                                                                                     |
| `/admin/roles`                    | ADMIN_PERMISSIONS_MANAGE          | page shows its own Access denied                                                                                     |
| `/admin/usage`                    | ADMIN_USAGE_VIEW                  | no page-specific call                                                                                                |
| `/research/providers`             | RESEARCH_PROVIDERS_MANAGE         | allowed: /research/search-providers; refused: 1 x 403                                                                |
| `/research/platforms`             | RESEARCH_PROVIDERS_MANAGE         | refused (1 x 403)                                                                                                    |
| `/research/governance`            | RESEARCH_PROVIDERS_MANAGE         | refused (3 x 403)                                                                                                    |
| `/research/runs`                  | RESEARCH_RUNS_VIEW                | refused (1 x 403)                                                                                                    |
| `/routing/replay`                 | ROUTING_REPLAY_USE                | refused (1 x 403)                                                                                                    |
| `/routing/recovery`               | ROUTING_RECOVERY_USE              | refused (1 x 403)                                                                                                    |
| `/routing/adaptive-insights`      | ROUTING_ADAPTIVE_INSIGHTS_VIEW    | refused (1 x 403)                                                                                                    |
| `/routing/playground`             | ROUTING_PLAYGROUND_USE            | ALLOWED: /chat-messages/model-access/local                                                                           |
| `/models/discovery`               | MODELS_DISCOVERY_VIEW             | allowed: /ollama/packs; refused: 3 x 403                                                                             |
| `/models/local-frontier`          | MODELS_LOCAL_FRONTIER_VIEW        | ALLOWED: /llamacpp/catalog, /llamacpp/hardware, /llamacpp/runtime/info, /llamacpp/models/loaded, /llamacpp/pull-jobs |
| `/agent/activity-memory`          | AGENT_ACTIVITY_MEMORY_VIEW        | ALLOWED: /agent/activity-memory                                                                                      |
| `/agent/activity`                 | AGENT_ACTIVITY_VIEW               | ALLOWED: /agent/capabilities                                                                                         |
| `/agent/capabilities`             | AGENT_CAPABILITIES_MANAGE         | ALLOWED: /agent/capabilities                                                                                         |
| `/agent/marketplace`              | AGENT_MARKETPLACE_USE             | ALLOWED: /agent/marketplace/listings                                                                                 |
| `/agent/recipes`                  | AGENT_RECIPES_USE                 | ALLOWED: /agent/recipes                                                                                              |
| `/agent/repos`                    | AGENT_REPOS_MANAGE                | ALLOWED: /agent/repos                                                                                                |
| `/agent/terminal`                 | AGENT_TERMINAL_USE                | ALLOWED: /agent/commands                                                                                             |
| `/dashboard`                      | VIEW_DASHBOARD                    | ALLOWED: /ollama/models, /chat-threads                                                                               |
| `/connectors`                     | ADMIN_CONNECTORS_MANAGE           | no page-specific call                                                                                                |
| `/routing`                        | ADMIN_ROUTING_MANAGE              | allowed: /chat-messages/model-access/local; refused: 1 x 403                                                         |
| `/models`                         | MODELS_CATALOG_VIEW               | no page-specific call                                                                                                |
| `/research`                       | ADMIN_SYSTEM_VIEW                 | no page-specific call                                                                                                |
| `/workspace/sync-health`          | ADMIN_WORKSPACES_VIEW             | refused (1 x 403)                                                                                                    |
| `/observability/users`            | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/providers`        | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/models`           | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/plans`            | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/surfaces`         | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/consumption`      | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability/tracing`          | ADMIN_USAGE_VIEW                  | refused (5 x 403)                                                                                                    |
| `/observability`                  | ADMIN_SYSTEM_VIEW                 | refused (5 x 403)                                                                                                    |
| `/audits`                         | ADMIN_SYSTEM_VIEW                 | refused (1 x 403)                                                                                                    |
| `/logs`                           | ADMIN_LOGS_VIEW                   | refused (4 x 403)                                                                                                    |
| `/admin`                          | ADMIN_USERS_MANAGE                | page shows its own Access denied                                                                                     |

## Open gaps

- Verdict is PARTIAL: open route-gate decision, no production build, and these were NOT run: the YouTube connect card
  (Highlight Studio was switched off by another track at that moment), the Highlight model step (another track was
  changing it), the Smart Router add-entry form, picker selection and save, axe on research governance, and
  landscape and RTL for the feature-access screens.
- Throw-away accounts were deactivated, roles deleted and plans retired (the API has no hard delete). Of the shared
  settings only the research `pro` deep-run value was written, by the governance script, and it was put back
  (compared before and after).
- Tooling: Playwright headless shell build 1255 was installed on this PC (`install --only-shell chromium`); the Next
  dev cache volume was cleared three times after Turbopack cache and PostCSS failures.
