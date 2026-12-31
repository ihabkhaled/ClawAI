# Routing and Pages

> Complete reference for all routes, pages, auth guards, and page state handling.

---

## 1. Route Structure

ClawAI uses Next.js 16 App Router with route groups for layout separation (paths relative to `apps/claw-frontend/`):

<!-- docs:example -->

```
src/app/
  (auth)/              # Unauthenticated layout (minimal chrome)
    login/page.tsx     # Login page
  (portal)/            # Authenticated layout (sidebar + header shell)
    layout.tsx         # Shell layout with sidebar, header
    dashboard/page.tsx
    chat/page.tsx
    chat/[threadId]/page.tsx
    chat/compare/page.tsx
    connectors/page.tsx
    connectors/[connectorId]/page.tsx
    models/page.tsx
    models/local/page.tsx
    context/page.tsx
    routing/page.tsx
    routing/replay/page.tsx
    memory/page.tsx
    files/page.tsx
    plugins/page.tsx
    plugins/installed/page.tsx
    plugins/[slug]/page.tsx
    observability/page.tsx
    audits/page.tsx
    logs/page.tsx
    admin/page.tsx
    admin/plugins/page.tsx
    settings/page.tsx
  layout.tsx           # Root layout (Providers wrapper)
  (marketing)/         # Public pages, including `/`
  providers.tsx        # QueryClient, ThemeProvider, LocaleProvider, Toaster
  globals.css          # Global styles and CSS variables
```

---

## 2. Page Inventory (20 Pages)

### Authentication

| Route    | Page  | Controller Hook | Purpose                       | Auth Required |
| -------- | ----- | --------------- | ----------------------------- | ------------- |
| `/`      | Home  | None            | Public marketing home page    | No            |
| `/login` | Login | `useLogin`      | Email/password authentication | No            |

### Portal (Authenticated)

| Route                       | Page             | Controller Hook          | Purpose                                                                                                         |
| --------------------------- | ---------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `/dashboard`                | Dashboard        | `useDashboardPage`       | Overview stats, recent activity, health                                                                         |
| `/chat`                     | Chat             | `useChatPage`            | Thread list, create new thread, pin/archive                                                                     |
| `/chat/[threadId]`          | Chat Thread      | `useThreadDetailPage`    | Conversation, composer, model selector                                                                          |
| `/chat/compare`             | Parallel Compare | `useParallelComparePage` | Multi-model side-by-side response comparison                                                                    |
| `/connectors`               | Connectors       | `useConnectorsPage`      | Cloud provider connector list                                                                                   |
| `/connectors/[connectorId]` | Connector Detail | `useConnectorDetailPage` | Config, models, health events, sync runs                                                                        |
| `/models`                   | Models           | `useAllModels`           | All available models across connectors                                                                          |
| `/models/local`             | Local Models     | `useLocalModelsPage`     | Ollama model management, pull, roles                                                                            |
| `/routing`                  | Routing          | `useRoutingPage`         | Routing policies CRUD, recent decisions                                                                         |
| `/routing/replay`           | Replay Lab       | `useReplayLabPage`       | Replay historical routing decisions, compare old vs new                                                         |
| `/memory`                   | Memory           | `useMemoryPage`          | Memory records list, create, edit, toggle; `?memoryId=` opens that memory in the editor (ADR-134)               |
| `/context`                  | Context Packs    | Context pack hooks       | Context packs management, items; `?packId=` opens that pack (ADR-134)                                           |
| `/files`                    | Files            | `useFilesPage`           | File upload, list, ingestion status                                                                             |
| `/observability`            | Observability    | Health hooks             | Aggregated health dashboard                                                                                     |
| `/audits`                   | Audits           | `useAuditsPage`          | Audit log viewer with filters                                                                                   |
| `/logs`                     | Logs             | `useLogsPage`            | Client and server log viewer                                                                                    |
| `/admin`                    | Admin            | `useAdminPage`           | User management (ADMIN role only)                                                                               |
| `/admin/credit`             | Admin            | `useAdminCreditPage`     | Add or remove credit on any user's wallet (`ADMIN_CREDIT_MANAGE`); a minus sign removes credit; reason required |
| `/settings`                 | Settings         | `useSettingsPage`        | Preferences, password, appearance, language                                                                     |

---

## 3. Authentication Guard

### Middleware (`src/proxy.ts`)

The Next.js middleware provides a lightweight server-side check:

```typescript
const PUBLIC_PATHS = ['/login'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublicPath = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  if (isPublicPath) {
    return NextResponse.next();
  }

  // Client-side auth guard handles the actual redirect
  return NextResponse.next();
}
```

The middleware matches all request paths except API routes, static files, and assets.

### Client-Side Auth Guard (`src/hooks/auth/use-auth-guard.ts`)

The `useAuthGuard` hook performs the actual authentication check on the client:

1. Reads `isAuthenticated` from `useAuthStore`
2. If not authenticated, redirects to `/login`
3. If authenticated, returns the current user

This hook is called by the portal layout (`src/app/(portal)/layout.tsx`) to protect all authenticated routes.

### Login Flow

1. User submits credentials on `/login`
2. `useLogin` hook calls `authRepository.login()`
3. Backend returns `{ tokens: { accessToken }, user }` and sets the refresh token as an HttpOnly cookie (ADR-279)
4. `useAuthStore.setAuth()` keeps the access token in memory and persists only the user and session flags
5. Redirect to the `returnTo` address, or to `/chat`. A `returnTo` of `/dashboard` becomes `/chat` for an account
   without `VIEW_DASHBOARD`

### Route Permission Gate

`ROUTE_PERMISSIONS` (`constants/route-permissions.constants.ts`) maps a path prefix to a permission and/or a plan
feature. `PortalContent` asks `useRoutePermissionGuard` and draws the page, a spinner while the answer is not
known yet, or a refusal. It never redirects. The path is compared without its language (`/ar/logs` is `/logs`).
Administrators pass every entry. This shapes the interface only: each service enforces access itself.

| The refusal is because                                                       | The page shows                                                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| only the plan lacks the feature (Compare, the nine chat labs, plugins)       | `PlanLockedOffer`: "{feature} is locked on your plan", "Your plan does not include it", the plans link |
| the role lacks the permission (also when the plan lacks the feature as well) | `AccessDenied`: the permission message and the way back home                                           |
| the plan could not be read                                                   | `AccessDenied`: no claim about the plan                                                                |

Nothing in the product may lead an account into a refusal:

| Source of a link                                        | Rule                                                             |
| ------------------------------------------------------- | ---------------------------------------------------------------- |
| Sidebar, mobile drawer, bottom bar, breadcrumbs         | filtered by the same table                                       |
| "Back" buttons on refused or unavailable pages          | `useHomeDestination()`: dashboard with `VIEW_DASHBOARD`, or Chat |
| `returnTo` after sign-in                                | `resolveRouteForUser()`: the same rule, in the same language     |
| Dashboard shortcuts, Memory and Context links from chat | `useCanOpenRoute()`: not drawn when refused                      |
| PWA shortcuts and start address                         | only pages the seeded `USER` role opens                          |
| Product tours                                           | not offered or listed on a refused page                          |

The seeded `USER` role does not hold `VIEW_DASHBOARD`; Chat is its home. The gate was silently off on every
`/<language>/` address from 2026-07-26 to 2026-12-01 because it compared the prefixed path.
`constants/__tests__/ordinary-user-navigation.test.tsx` and `tests/e2e/route-gate.spec.ts` keep it on.

### Token Refresh

The HTTP client (`src/lib/http-client.ts`) handles token refresh automatically:

1. Request interceptor attaches `Authorization: Bearer <token>` to all requests
2. Response interceptor catches 401 responses
3. Attempts refresh via `POST /auth/web-session/refresh`; the browser sends the HttpOnly cookie
4. On success: keeps the new access token in memory, retries the failed request
5. On a refusal (400, 401, 403): clears auth, redirects to `/login`; on anything else the session is kept
6. Concurrent requests share one refresh; tabs take turns through a Web Lock

---

## 4. Route Constants

Navigation routes are defined in `src/constants/routes.constants.ts` for type-safe routing.

Sidebar navigation items are defined in `src/constants/sidebar.constants.ts`, mapping each route to its icon, label (i18n key), and required role.

---

## 5. Page State Handling

Every page must handle three states: loading, error, and empty.

### Loading State

Use skeleton components that match the page layout:

```tsx
if (isLoading) {
  return <DashboardSkeleton />;
}
```

### Error State

Display a meaningful error message with retry option:

```tsx
if (error) {
  return <ErrorState message={error.message} onRetry={refetch} />;
}
```

### Empty State

Show an empty state with guidance and primary action:

```tsx
if (!data || data.length === 0) {
  return (
    <EmptyState
      title={t('connectors.noConnectors')}
      description={t('connectors.noConnectorsDescription')}
      action={{ label: t('connectors.create'), onClick: openCreateDialog }}
    />
  );
}
```

### Complete Page Template

```tsx
'use client';

import { useFeaturePage } from '@/hooks/feature/use-feature-page';

export default function FeaturePage(): ReactElement {
  const {
    data,
    isLoading,
    error,
    // ... other controller hook values
  } = useFeaturePage();

  if (isLoading) {
    return <FeatureSkeleton />;
  }

  if (error) {
    return <ErrorState message={error.message} />;
  }

  if (!data || data.length === 0) {
    return <EmptyState />;
  }

  return <FeatureContent data={data} />;
}
```

---

## 6. Dynamic Routes

### Thread Detail (`/chat/[threadId]`)

Uses Next.js dynamic segment. The `threadId` parameter is extracted via `useParams()` inside the controller hook:

```typescript
// src/hooks/chat/use-thread-detail-page.ts
export function useThreadDetailPage() {
  const params = useParams<{ threadId: string }>();
  const threadId = params.threadId;
  // ... compose hooks using threadId
}
```

### Connector Detail (`/connectors/[connectorId]`)

Same pattern with `connectorId` parameter.

### Routing Replay Lab (`/routing/replay`)

Static route (no dynamic segments). The `useReplayLabPage` controller hook manages:

- **Filters**: date range picker, routing mode dropdown, provider dropdown, limit input
- **Summary card**: shows totalReplayed, changedCount, improvedCount, regressedCount, avgConfidenceDelta
- **Results table**: paginated list of replay results with old vs new provider/model, confidence delta, and changed indicator
- Calls `POST /routing/replay` via the routing repository

### Parallel Compare (`/chat/compare`)

Static route. The `useParallelComparePage` controller hook manages:

- **Model picker**: multi-select dropdown allowing 2-5 provider/model pairs
- **Prompt input**: shared textarea for the prompt sent to all selected models
- **Response grid**: side-by-side cards showing each model's response, token counts, and latency
- **Summary bar**: total latency, success/failure count, token usage comparison
- Calls `POST /chat-messages/parallel` via the chat repository

---

## 7. RBAC-Protected Pages

Some pages require specific user roles:

| Page   | Required Role | Behavior if Unauthorized              |
| ------ | ------------- | ------------------------------------- |
| Admin  | ADMIN         | Shows access denied message           |
| Others | Any role      | Accessible to all authenticated users |

The sidebar conditionally shows navigation items based on the user's role, and the page itself checks the role in its controller hook.

## 8. Every internal link names a page (2026-12-03)

`src/app/__tests__/internal-links-resolve.test.ts` reads the real route tree (every `page.tsx` under `src/app`) and fails on
an address that matches none: each `ROUTES` entry, each literal `href`, `push`, `redirect` or `path` written in the source
(repositories and services hold API paths and are skipped), and each page agent-service builds a link to
(`NEXT_PUBLIC_APP_URL}/...`). It found two dead links: the agent recipes list linked every recipe name to
`/agent/recipes/<id>` (no such page; the name is now plain text), and agent-service's headless sign-in sent people to
`/agent/pair?code=<user code>` (no such page).

`/agent/pair` is now a page. It approves or denies a device user code (`approveDeviceCode` / `denyDeviceCode`, endpoints
that already existed) and shares its screen with `/agent/connect` (`ConnectDeviceView`); `/agent/connect` approves a
pairing link's `pairingCode`. Both sit under `/agent`, so `AGENT_USE` opens them. A signed-in crawl of the sidebar and
the pages it opens, as an ordinary user, an administrator and a user with a custom role, is
`tests/e2e/internal-links-crawl.spec.ts`.

## 9. `/admin/credit` (2026-12-05)

Sidebar: Admin, "User credit" (`nav.adminCredit`). Controller `useAdminCreditPage` composes `useAdminCreditWallet` (looks up
and adjusts one wallet through `POST /api/v1/admin/credit/wallets/:userId/adjust`) and `useCreditAdjustmentForm` (typed in
dollars, parsed to integer micro-USD by `parseCreditAdjustment`). The page renders `CreditAdjustmentCard` and
`AdminCreditWalletCard`. Copy: `adminCredit.*` in all 13 locales (`admin-credit-translations.ts`). The user is found by
pasting an id from the Users page; there is no user picker and no package management on this page yet. Spec:
`tests/e2e/admin-credit.spec.ts`.

## `/admin/refunds`: bought credit (2026-12-25)

Below the plan charges, `TopupRefundSection` (`hooks/admin/use-admin-topup-refunds.ts`, the shared `Pagination`) lists credit
top-ups from `GET /api/v1/admin/billing/refunds/topup-transactions` with what was paid, refunded, in progress, unused and
refundable. It is read only. An amount the server could not read shows as "Not known", never as zero.

## `/research/providers` (admin)

The search providers screen. Table: key state, one-click on/off, out of credit, chat or Deep research only, cost per call; a vendor bar
filters by vendor and sets a vendor key; edit has the engine and the folded mapping; Duplicate picks the engine; Test shows the fixed
sentence and the first three results; Templates edits or switches off a template. Only administrators read the full list
(`GET /research/search-providers`); chat pickers read `/choices`. Words: `researchProviderEdit.*` and `researchProviderTemplates.*` (13 languages).

## Free plan credit notice

`components/billing/free-credit-notice.tsx` is the one notice, used by `/pricing` (read server side by
`lib/pricing/credit-notice-api.ts`) and by `/billing` for Free users (`hooks/billing/use-free-credit-notice.ts`).
When auth-service cannot answer `GET /api/v1/credit/notice`, nothing is shown.
On `/billing`, an account whose trial has ended (`plan.isTrialExpired`) sees only
`billing.creditNotice.trialEnded`: no free chat or video, choose a paid plan. No free-tier promise, no credit link and
no reason (rules/43). Access itself is decided by auth-service.
A refund with no answer from the gateway shows **Record what happened** on its row (`RefundResolutionDialog`): the
admin records what the gateway dashboard shows. It sends no money.

## Testing and tuning phase notice

`components/billing/pricing-stage-notice.tsx` is the one notice ("Prices and limits are still being tuned"), with one key
set, `billing.pricingStage.*`, in 13 languages (`lib/i18n/locales/pricing-stage-translations.ts`). The admin setting
`auth.billing.pricingStageNotice.enabled` hides it everywhere.

| Where                                                                                                               | Read by                                              |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `/`, `/pricing` (under the pricing heading), `/terms`, `/refund-cancellation`, `/features/deep-research`            | the server page, `lib/pricing/pricing-stage-api.ts`  |
| `/features/highlight-studio`, only beside the live plan numbers                                                     | the server page                                      |
| `/plan`, `/billing`, `/billing/checkout`, the plan change and credit top-up dialogs, the Highlight plans comparison | `components/billing/portal-pricing-stage-notice.tsx` |

`components/billing/deep-research-price-rules.tsx` says the Deep research cancel, report and option rules (keys
`billing.deepResearchRule.*`): `/terms`, `/refund-cancellation`, `/features/deep-research`, the Deep research teaser
(home, pricing, features), the buy card, the Deep research page, the paid start boxes (page and chat) and the job page
while the job can be cancelled. While the answer carries no `deepResearchRule` it draws one sentence only, true today:
a cancel after searching started does not undo the charge or the count, and is not compensated. Once it carries one, it
states the percentages from the admin settings, the smallest and largest amount one report may cost, the trial
phase line while `auth.deepResearchPricePhase` is TRIAL, and drops the "option never ran" line while no option is
priced. A page never writes its own percentage or amount. With a rule, the Deep research page and teaser also drop the
per-plan counts and the flat price, and the page's cost answer becomes `costAnswerPaid`. The chat cancel box keeps its
own longer words until then. The notice is also on the Deep research page and the paid start boxes.

`/refund-cancellation` also states the free trial length, read live from the trial plan in the public plan catalog
(`Plan.trialDurationDays`, `marketing.pricing.trialLength`); no page text carries the number, and an unreadable catalog
shows none. The budget texts under `deepResearchJobs.*` never promise that an unused part always returns: they point to
the cancel and refund rules.

A failed read shows the notice; in the app nothing is drawn until the answer arrives. A new page or screen that states a
price or a plan limit draws it too ([rule 66](../../rules/66-every-flagship-feature-ships-a-public-marketing-page.md)).

## Admin feedback list (2026-12-25)

`/admin/feedback`. "All" counts and lists every status except archived. Rows on the current page can be ticked (or all at
once) and moved to any status through `PATCH /feedback/admin/status`; refused tickets are counted in the toast.
`useAdminFeedbackSelection` counts only rows on screen, so a filter or page change never leaves a hidden ticket selected.
Search is debounced and server-side; ticket, created and updated columns sort on the server.
