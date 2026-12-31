# Claw Frontend - Development Rules & Standards

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

## Architecture Pattern

```
View (TSX) -> Controller (Hook) -> Service -> Repository/API
```

- **View (.tsx):** Pure render composition. No logic, no hooks (except controller hook), no fetch calls.
- **Controller Hook (useX):** Orchestrates state, queries, mutations, and side effects for a view.
- **Service:** Business logic orchestration layer. Transforms data, validates, composes repository calls.
- **Repository/API:** Raw API call wrappers. One function per endpoint.

---

## Absolute Rules

1. **NEVER** use `any` — use `unknown`, generics, or proper types.
2. **NEVER** disable lint rules — no `eslint-disable`, `@ts-ignore`, or `@ts-expect-error`.
3. **NEVER** use `console.log` — only `console.warn` and `console.error` are permitted.
4. **NEVER** use `!` non-null assertion operator.
5. **NEVER** use `==` or `!=` — always use `===` and `!==`.
6. **NEVER** use `var` — prefer `const`, use `let` only when reassignment is required.
7. **NEVER** hardcode user-facing text — prepare for i18n by extracting strings to constants or translation files.
8. **NEVER** use raw HTML `<select>`, `<input>`, or `<textarea>` — use shadcn/ui components.
9. **NEVER** put `const`, `interface`, `enum`, or `type` declarations inside ANY file that isn't a dedicated type/constant/enum file — this includes hooks, components, services, and stores. Types go in `src/types/`, enums in `src/enums/`, constants in `src/constants/`.
10. **NEVER** put custom hooks inside component files — hooks go in `src/hooks/`.
11. **NEVER** put utility functions inside component files — move to `src/utilities/` or `src/lib/`.
12. **NEVER** call React hooks (`useState`, `useEffect`, `useCallback`, `useRef`, `useMemo`, `useReducer`, `useContext`) directly in `.tsx` files — ALL hook logic must be in a controller hook extracted to `src/hooks/`. TSX files may only call ONE controller hook.
    12a. **NEVER** put inline sub-components (helper functions that return JSX) inside `.tsx` files — extract each to its own file in the same directory.
13. **NEVER** use string literal unions for domain values — use enums from `src/enums/`.
14. **NEVER** compare domain values with raw strings — use enum comparisons.
15. **NEVER** use `dangerouslySetInnerHTML`.
16. **NEVER** store secrets in `localStorage` or browser state.
17. **NEVER** inline `fetch` calls in TSX — use repository functions.
18. **TSX files = pure render composition ONLY.** No business logic.
19. All GET requests use TanStack Query `useQuery`.
20. All mutations use TanStack Query `useMutation`.
21. Query keys must be structured and reusable — use query key factories in `src/repositories/shared/query-keys.ts`.
22. All protected pages must use the auth guard.
23. Every page needs loading, empty, and error states handled.
24. No inline domain types, enums, or constants in TSX files.
25. Use `type` over `interface` unless declaration merging is needed.
26. All imports of types must use `import type { ... }` syntax.
27. Always handle API errors — never swallow errors silently.
28. Use `cn()` from `@/lib/utils` for conditional Tailwind classes.
29. No default exports except for Next.js pages/layouts.
30. No circular dependencies between modules.
31. **NEVER** render a close button inside a `Dialog` — `DialogContent` already renders one, and a second X leaves the user guessing which control owns the panel. `DialogTitle`/`DialogDescription` belong inside `DialogContent`, never as its sibling. See `rules/03-frontend-rules.md` → Dialog Rules.

---

## The harness panel is in the app language (2026-12-23)

Every request carries the page's language in `Accept-Language` (`lib/http-client.ts`, `utilities/sse.utility.ts`, source
`utilities/app-language.utility.ts`: URL locale first). A stage the server words in English is shown by its id through
`resolveShownStage` (`constants/harness-stage.constants.ts` rules, the `harnessStage` dictionary group in
`locales/harness-stage/<locale>.ts`); a new server stage needs its rule and 13 translations, and an unknown id falls
back to the server text. Never render `stage.label`, `stage.description`, `stage.actorName` or `stage.status` raw.
Details: docs/05-frontend/i18n-implementation.md.

## A new billing surface needs a usage label (2026-11-29)

Every `PaygSurface` has a line on the usage page: add it to the surface label map in
`constants/credit.constants.ts`, to `billing.credit.surface.*` in `types/i18n.types.ts` and in all
13 locales. `LIVE_ENHANCE` (Live "Enhance") is the latest.

## An unread subscription is not the free plan (2026-12-25)

`/billing` says "could not be loaded" (`billing.summary.loadError`) when the subscription read fails and
nothing is cached. `null` from a successful read still means a free account.

## Message times are in the app language (2026-12-25)

`formatShortDateTime(date, locale)` takes the app locale; never format a shown time with the browser's.

## Provider cost is money in the app language (2026-12-25)

`formatMicroUsd(value, locale)` in `billing-dashboard.utility.ts` writes admin cost cells; never print a
`USD` prefix by hand.

## Publishing platforms needs a picked list (2026-12-25)

The Platform apps tab offers unproven drafts as checkboxes (`publishableDrafts`) and sends only the ticked
slugs to `publish-ready`. No select-all: the server refuses a missing or empty list.

## A timed-out Compare lane speaks the app language (2026-12-25)

`CompareResultCard` shows `compare.timeoutNotice` for a `timeout` lane, never the stored server text.

## A picture lane in Compare is its card (2026-12-25)

An `IMAGE_*` lane with a card shows no text of its own; the stored text is a server placeholder.

## Tokens given back show under their usage bar (ADR-319, 2026-12-23)

`UsageWindowBar` shows `window.refunded` (tokens returned for a file we could not make) as a small line under the bar, only
when it is a finite number above 0; a missing field (older auth-service) reads as 0. The text is the plural phrase
`billing.usage.refunded.<form>` (`usage-refund-translations.ts`, all six forms filled), the count is formatted with the app
locale by `formatRefundedTokensText`. Keep the live modal and wallet chip free of it.

## The production image: one writable directory (2026-11-30)

The runtime stage copies the standalone build as root and runs as `nextjs` (uid 1001). `.next/cache` is the one
directory of the build output that user owns, so Next.js can keep its fetch, image and ISR cache there. Without
it production logged `unhandledRejection: EACCES ... mkdir .next/cache` and cached nothing. Never widen the
ownership to the server code (`chown -R`, `--chown`): `tools/__tests__/frontend-dockerfile-cache.test.mjs` fails.

The runtime stage also runs `apt-get upgrade` and removes the bundled npm: it never runs there, and its libraries
failed CI's image scan on 2026-11-30. Do not add a runtime step that needs `npm` or `npx`.

## The copyright notice is on every surface (ADR-316)

Every layout, header, footer, side navigation, drawer and error page renders `<CopyrightNotice />`
(`components/common/copyright-notice.tsx`, `COMPACT` in headers). The text and `https://claw-ai.co`
are constants in `@claw/shared-constants`, never a setting, env var or the site's own URL.
`src/__tests__/copyright-notice-coverage.test.ts` fails when a surface lacks it. It must print too:
`data-no-print` never wraps it, and `PortalShell` has a print-only line because its bars do not print.
The notice shows the app version beside it (`APP_VERSION`, left to right, outside the link so it wraps
instead of being cut). The side menu also keeps its version pill at the bottom left (`common.brandVersion` in
`sidebar.tsx`). The owner wants both: never remove it as a duplicate (`sidebar-footer.test.tsx` fails if it goes).

## No token in browser storage (ADR-279, 2026-12-11)

- The refresh token is an HttpOnly cookie the app never sees. The access token is in the auth store's memory
  only; storage holds `user`, `isAuthenticated`, `persistent`, `signedInAt`.
- After a reload `isAuthenticated` is true while `accessToken` is still null. Wait with `useAuthGuard` /
  `ensureAccessToken()`; never treat a missing token as signed out.
- Refresh only through `lib/session-refresh.ts`. A request outside `httpClient` or `connectSse` calls
  `ensureAccessToken()` first.
- Never persist a token, and never add one to `partialize`.
- Seeding a signed-in browser: `tests/e2e/helpers/web-session.ts`. Writing tokens to storage does nothing.

## Library Wrapping Rule

Every third-party library MUST be wrapped in a dedicated module. Components, hooks, services, and repositories NEVER import third-party packages directly — they import the wrapper. If the library changes, only the wrapper file needs updating.

**Already wrapped:**

- `src/services/shared/api-client.ts` wraps `fetch`
- `src/lib/utils.ts` wraps `clsx` + `tailwind-merge`

**Pattern for new libraries:** Create a wrapper in `src/utilities/<name>.utility.ts` or `src/lib/<name>.ts`, then import from the wrapper everywhere.

## Hook Architecture Rules

### Single Responsibility

- Each hook MUST do ONE thing. If a hook manages form state AND validation AND submission, split it.
- Controller hooks orchestrate smaller hooks — they should not contain business logic themselves.
- Pattern: `useConnectorFormState()` for form state, NOT one giant `useConnectorPage()` with everything.
- Connector "credit connector" switch (`isPayAsYouGo`, `ConnectorCreditField`) lives on the create/edit form and shows as a Credit/Included badge on `ConnectorCard`; plan form carries `creditConnectorFreeRequestsPerMonth` (blank = unlimited, 0 = off, 0..100000). It also carries the ADR-197 per-call limits `maxInputTokensPerCall` / `maxOutputTokensPerCall` (whole tokens 0..10,000,000) and `maxCostPerCallUsd` (typed in dollars, stored as `maxCostPerCallMicroUsd`); blank = no cap (sent as explicit `null` so an edit can lift a cap), 0 = refuse every platform-paid call.

### Size Limits

- **Max 50 lines per hook** (excluding imports and type annotations).
- If a hook exceeds 50 lines, split it into smaller focused hooks.
- Each smaller hook should be < 30 lines.

### No Inline Declarations in Hooks

- **NEVER** define `type`, `interface`, `enum`, or `const` inside hook files.
- Types for hook return values go in `src/types/<domain>.types.ts`.
- Constants used by hooks go in `src/constants/<domain>.constants.ts`.

### Hook Naming

- Controller hooks: `use-<component-name>.ts` (e.g., `use-chat-page.ts`)
- State hooks: `use-<feature>-state.ts` (e.g., `use-connector-form-state.ts`)
- Shared hooks: `src/hooks/common/use-<name>.ts` (e.g., `use-toggle.ts`, `use-debounce.ts`)

### Hook Composition Pattern

```
Page → usePageController()
         ├── useFeatureA()
         ├── useFeatureB()
         └── useSharedHook()
```

### A form filled from server data is filled while rendering, never in an effect (2026-12-17)

`useEffect(() => setValues(baseline), [baseline])` paints one frame with the old, empty fields, and a slow CI machine read
that frame (a red `main`). Keep the last seeded input in state and compare it while rendering, as
`use-security-settings-form.ts` and `use-context-save-proposal-form.ts` do.

## Extraction Table

| What              | Where                                      |
| ----------------- | ------------------------------------------ |
| Hooks             | `src/hooks/useX.ts`                        |
| Types             | `src/types/<domain>.types.ts`              |
| Enums             | `src/enums/<name>.enum.ts`                 |
| Constants         | `src/constants/<name>.constants.ts`        |
| Query keys        | `src/repositories/shared/query-keys.ts`    |
| Helpers / Utils   | `src/utilities/<name>.utility.ts`          |
| Schemas           | `src/lib/validation/<name>.schema.ts`      |
| Repositories      | `src/repositories/<domain>.repository.ts`  |
| Services          | `src/services/<domain>.service.ts`         |
| UI Primitives     | `src/components/ui/` (shadcn/ui generated) |
| Common Components | `src/components/common/`                   |
| Layout Components | `src/components/layout/`                   |

---

## TanStack Query Patterns

### Query Key Factories

```typescript
// src/repositories/shared/query-keys.ts
export const agentKeys = {
  all: ['agents'] as const,
  lists: () => [...agentKeys.all, 'list'] as const,
  list: (filters: AgentFilters) => [...agentKeys.lists(), filters] as const,
  details: () => [...agentKeys.all, 'detail'] as const,
  detail: (id: string) => [...agentKeys.details(), id] as const,
};
```

### Rules

- `useQuery` for all reads — never raw fetch in components.
- `useMutation` for all writes — with `onSuccess` invalidation.
- Use `placeholderData: keepPreviousData` for paginated queries.
- Use `isFetching` (not `isLoading`) for DataTable loading prop.
- Prefer `invalidateQueries` over manual `refetch`.
- Wrap query/mutation hooks in controller hooks — never call `useQuery`/`useMutation` directly in TSX.

---

## Styling Rules

- Use CSS variables for theming (`--background`, `--foreground`, `--primary`, etc.).
- Use semantic Tailwind classes (`text-muted-foreground`, `bg-card`, `border-border`, etc.).
- **No** `dark:` prefixes — CSS variables handle dark mode automatically.
- **No** raw color classes (`text-blue-500`) for semantic meaning — use design tokens.
- Use `cn()` for combining conditional classes.
- Responsive design: mobile-first with `sm:`, `md:`, `lg:` breakpoints.
- **Anything that has to grow for a finger uses `touch:`, never `max-md:`.**
  `touch:` is a custom variant declared in `globals.css` matching
  `(hover: none) and (pointer: coarse)` as well as `max-width: 767px`. A width
  test alone misses a phone in landscape, which reports 915x412 and silently
  falls back to desktop sizing — the cause of most of the 2026-08-22 mobile
  regression. Use it for touch targets (44px), form-control size (16px, or iOS
  zooms the page on focus), and for switching a table to cards.
  A test asserts `max-md:` never returns.
- **Screen capture is desktop-only.** `getDisplayMedia` does not exist on any
  mobile browser, so `useScreenshotCapture` reports `isSupported` and the UI
  hides the button rather than failing on tap. Cancelling the picker is
  `NotAllowedError` — a decision, not an error, and it must stay silent.
- **`.safe-bottom` and `.safe-top` assign padding, so they beat `p-*`.** They
  live in `@layer utilities` and are declared later, so an element carrying both
  `p-5` and `safe-bottom` ends up with a bottom padding of the safe-area inset
  alone — 0px on desktop. That is how the PWA install banner got buttons flush
  against its border while every other edge had air. Pair them with a base class
  (`safe-bottom-base-5`, `safe-top-base-4`, `safe-bottom-base-nav`) so the two
  declarations cooperate.
- **Two features pinning a control to the same corner need a shared rail.**
  `FLOATING_ACTION_RAIL_SLOT_ONE`/`_TWO` in
  `constants/floating-action.constants.ts` own the mobile bottom-end stack; the
  chat FAB and the feedback launcher each take a slot. They previously computed
  the same offset independently and sat on top of each other.
- **Every grid names its base column count.** `grid gap-4 lg:grid-cols-2` and
  plain `grid gap-3` both leave the mobile track implicit, and an implicit track
  is sized to its content — which is how a 288px grid laid out a 350px card and
  scrolled `main` sideways. Write `grid grid-cols-1 ...`; `grid-flow-*`,
  `auto-cols-*` and `grid-rows-*` are the deliberate exceptions.
- **No relative `@import` in `globals.css`.** In `next dev`, Turbopack runs
  Tailwind without a file path, so `@import '../styles/x.css'` resolves from the
  app root and a build-error overlay covers every page; production builds hide
  it. Import plain CSS from `app/layout.tsx` (`import '@/styles/animations.css'`).
  Package imports (`tailwindcss`, `highlight.js/...`) are fine (2026-11-22).
- **A picker row's extra tags must be able to shrink.** The desktop Compare list
  is ~260px wide, so a row with name, cost mark and "Not on your plan" overflowed
  sideways. The tag that is least important takes `truncate-fixed min-w-0` plus
  a `title`, never `shrink-0` (2026-11-22).

---

## Component Rules

- **shadcn/ui** for all form inputs (Input, Select, Textarea, Checkbox, etc.).
- **DataTable** for all tabular data display.
- **PageHeader** for consistent page headers.
- **EmptyState** for empty data states.
- **StatusBadge** for status display with color coding.
- **Skeleton** components for loading states.
- All components receive data via props — no internal data fetching.

---

## File Organization

```
src/
  app/                    # Next.js App Router pages and layouts
  components/
    ui/                   # shadcn/ui primitives (auto-generated, do not manually edit)
    common/               # Shared composed components
    layout/               # Shell layout components
    <feature>/            # Feature-specific composed components
  hooks/                  # Controller hooks and shared hooks
  services/               # Business logic orchestration
  repositories/           # API call wrappers
    shared/               # Shared query keys, API client
  types/                  # TypeScript type definitions
  enums/                  # TypeScript enum definitions
  constants/              # Application constants
  utilities/              # Helper/utility functions
  lib/                    # Framework utilities (cn, validation schemas)
    validation/           # Zod schemas
  stores/                 # Zustand stores (minimal client-only state)
```

---

## Commands

| Command                | Description                                 |
| ---------------------- | ------------------------------------------- |
| `npm run dev`          | Development server on port 3000             |
| `npm run build`        | Production build                            |
| `npm run lint`         | Oxlint check                                |
| `npm run lint:strict`  | Oxlint check with zero warnings             |
| `npm run lint:fix`     | Oxlint auto-fix                             |
| `npm run format`       | Prettier format all source files            |
| `npm run format:check` | Check formatting without writing            |
| `npm run typecheck`    | TypeScript type checking                    |
| `npm run validate`     | Full validation (typecheck + lint + format) |
| `npm run test`         | Run unit tests                              |
| `npm run test:watch`   | Run tests in watch mode                     |
| `npm run test:cov`     | Run tests with coverage                     |
| `npm run test:e2e`     | Run Playwright end-to-end tests             |

---

### How the unit tests run

A worker runs many spec files (`isolate: false`), about four times faster than one process per file. Each file
still starts clean: `tests/new-window.setup.ts` gives it a new jsdom window, and the setup files put globals, env,
timers and mocks back after it. If a spec passes alone and fails in the suite, fix the leak in the spec's own
clean-up or in `tests/*.setup.ts`, never by changing an assertion. After a change to this setup, prove the suite
unchanged with `node tools/vitest/verify-suite.mjs --ws=apps/claw-frontend --ref=<commit before>`.

## Code Quality Checklist

Before every commit, verify:

- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run lint:strict` passes with zero warnings
- [ ] `npm run format:check` passes
- [ ] No `any` types anywhere
- [ ] No `eslint-disable` comments
- [ ] No `console.log` statements
- [ ] All new pages have loading, empty, and error states
- [ ] All new API calls go through repositories
- [ ] All new queries use TanStack Query with proper key factories
- [ ] All types extracted to `src/types/`
- [ ] All enums extracted to `src/enums/`
- [ ] All constants extracted to `src/constants/`
- [ ] TSX files contain only render composition

---

## Security Rules

1. Never store API keys, tokens, or secrets in client-side code or browser storage.
2. All sensitive configuration goes through environment variables (`NEXT_PUBLIC_` prefix for client-accessible only).
3. Validate all user input with Zod schemas before processing.
4. Sanitize any data rendered from external sources.
5. Use HTTPS for all API calls.
6. Implement proper CSRF protection for mutations.
7. Never expose internal error details to users — show user-friendly messages.
8. Auth tokens must be stored securely (httpOnly cookies preferred over localStorage).

## Workflow Phase Requirements

All frontend work MUST follow the phases defined in the root `CLAUDE.md`:

- **Phase 0** (Planning Gate): Map all affected pages/components/hooks/types before coding
- **Phase 0g** (Business Framing): Define user states, loading/error/empty/success for every new page
- **Phase 6** (Frontend Implementation): Follow exact order: types→enums→constants→repository→hooks→components→page→i18n
- **Phase 8** (Validation): typecheck + lint + test + build before any commit
- **Phase 9** (UI testing): Manually verify all loading/empty/error/success states after implementation

## Pre-Implementation Checklist (frontend)

Before writing frontend code:

- [ ] Read root CLAUDE.md
- [ ] Read apps/claw-frontend/CLAUDE.md (this file)
- [ ] Read existing hook/component structure for the feature area
- [ ] Confirm backend API contract exists and is stable
- [ ] Confirm all i18n key names planned
- [ ] Confirm all required types are mapped from backend DTOs

## Post-Implementation Checklist (frontend)

After implementing any frontend change:

- [ ] `npm run typecheck` → 0 errors
- [ ] `npm run lint` → 0 errors
- [ ] `npm run test` → all pass
- [ ] `npm run build` → success
- [ ] All new pages have: loading state, empty state, error state, success state
- [ ] All form controls use shadcn/ui (NO raw `<select>`, `<input>`, `<textarea>`)
- [ ] All page component functions have explicit `React.ReactElement` return type
- [ ] All new text has i18n keys in ALL 13 locale files (en, ar, de, es, fa, fr, hi, it, ja, pt, ru, th, zh)
- [ ] No React hooks directly in `.tsx` files (all in controller hook)
- [ ] No inline types/enums/constants in any `.tsx` or hook file
- [ ] All poll hooks detect `meta?.['error'] === true` to stop polling
- [ ] All poll hooks detect success metadata to stop polling
- [ ] No raw string comparisons — use enum comparisons
- [ ] `import type { ... }` for all type-only imports
- [ ] All new components receive data via props (no internal fetching)

## Required Output Format

After completing any frontend implementation:

1. **Files changed** (list with purpose of each change)
2. **New routes added** (page paths)
3. **New hooks** (what each does)
4. **i18n keys added** (count per locale)
5. **Evidence**: typecheck output, lint output, test output
6. **Known gaps or follow-up items**

## A send receipt is not run state (2026-12-30)

`sendParallel` answers "accepted" at once. Never render "processing" from that answer (`mutation.data` is never cleared,
so it never ends): the thread owns the run. In-thread Compare closes on success; its prompt is full width with the send
button below it. See `docs/05-frontend/chat-surface-layout.md`.

## Floating UI must register itself (2026-08-27)

Toasts stack from the bottom edge, and so does everything else that floats there.
The viewport used to reserve space for exactly one obstacle — the mobile bottom
nav — as a hardcoded height, so toasts landed on the feedback launcher, the chat
FAB and the PWA install prompt.

**Toasts stack from the TOP edge** (2026-08-28), below the header. This reverses
the earlier move to the bottom: the bottom is where the launcher, the chat FAB,
the install prompt, the composer and the mobile nav already live, so the column
had to dodge five things and sat somewhere different on every page.

Add `data-top-obstacle` to any band pinned across the top, and
`data-rail-obstacle` to bottom-anchored furniture the floating rail would land
on. `useFloatingObstacleClearance` measures them and writes the offset. Never
hardcode a clearance that encodes another component's height, and never assemble
a Tailwind class by interpolation — Tailwind scans source text, so a computed
class is one it never generates. Anything dynamic goes through a CSS custom
property with a static `var()` in the class string and a fallback.

**Two registries, opposite edges.** `data-top-obstacle` → `--toast-top-clearance`
for the toast column; `data-rail-obstacle` → `--rail-obstacle-clearance` for the
rail. One hook measures both; `FloatingClearanceEdge` picks the edge. The old
`data-floating-obstacle` registry existed only so a bottom-anchored toast column
could dodge the launcher, and was removed with the move rather than left as a
tag that looks meaningful and does nothing.

Two lifecycle traps, both silent: a cleanup that cancels a queued frame must
also null the handle (otherwise the scheduler believes one is pending forever
and the hook never measures again), and a box that moves without resizing fires
no observer at all — hence the bounded settle pass.

Full rule: `rules/36-floating-ui-and-toast-clearance.md`.

## Editorial marketing classes are hand-written, not Tailwind (2026-08-27)

The `/compare/*` and `/coding-agent*` pages are styled by a BEM vocabulary in
`globals.css`, not by utilities. A class name that never made it into the
stylesheet is therefore **invisible**: the markup renders, typecheck and build
pass, and the section is simply unstyled. The coding-agent pages shipped with
six such names — the install buttons rendered as one cream slab and every list
item ran its title into its body with no separator.

`components/marketing/__tests__/editorial-class-vocabulary.test.ts` now fails on
any `editorial-*` class used in TSX but absent from `globals.css`. Before adding
a class, check whether the vocabulary already has one: `__cta` is the panel,
`__cta-primary`/`__cta-secondary` are the buttons inside it.

Illustrations of another product's interface are drawn (`editorial-figure`),
never screenshotted — a VS Code screenshot is wrong the moment the reader's
theme, version or language differs, and a picture that disagrees with the screen
is worse than none. Literal UI words quoted inside a figure ("Extensions",
"Install") stay untranslated on purpose; the accessible name comes from the
translated step title on the `<figure>`.

## Local Frontier (llama.cpp) page

Route: `/models/local-frontier`. Sidebar nav entry: `nav.modelLocalFrontier`. Page composition:

- Controller hook: `useLocalFrontierCatalogPage` (`src/hooks/local-frontier/use-local-frontier-catalog-page.ts`) — composes 14 sub-hooks (catalog, hardware, runtime info, loaded model, pull jobs, initiate/cancel/retry pull, refresh catalog/hardware, load/unload/delete model, update runtime config, SSE progress).
- Components: `HardwarePanel`, `FilterBar`, `DownloadsDrawer` (with live SSE progress via `usePullProgressSse`), 3 dialogs (`DeleteWeightsDialog`, `OverridePromptDialog`, `RuntimeConfigDialog`).
- Chat ModelSelector (`useAvailableModels`) shows `local-llamacpp` group with READY frontier models, sorted right after `local-ollama` group.
- All ~80 new strings added to all 13 locales (`en/ar/de/es/fa/fr/hi/it/ja/pt/ru/th/zh`).

The sidebar GPU badge (`useGpuBadge`) asks `/llamacpp/hardware` only when `GET /chat-messages/model-access/local`
lists a `local-llamacpp` model, so a server without llama.cpp sees no 502 on admin pages. With llama.cpp running and no
model installed yet the badge reads "CPU only" until the Local Frontier page has been opened.

**Next 16 `priority` only preloads an image.** The largest element above the fold also needs
`fetchPriority="high"`, or the browser fetches it at low priority behind the scripts.

## A run that starts without announcing itself is invisible (2026-08-28)

Reported as "sometimes the answer doesn't show until I refresh". Reproduced and
fixed; the reproduction is in `use-thread-detail.test.tsx` and it fails against
the old code.

`useThreadDetail` only opens the SSE subscription and starts polling while
`isWaitingForResponse` is true. **Every flow that starts a run must call
`startWaitingForResponse()`.** Sending and regenerating did. Editing a prompt —
which re-runs the thread from that message — did not, so the reply was streamed
to nobody and written to a database nothing was reading. It appeared on the next
remount, which is exactly what a refresh is.

There is a recovery effect for precisely this case: a transcript ending in a
`USER` message with no answer re-arms the waiting state. It could not fire,
because it was gated on a `waitingSuppressedRef` **boolean** that the previous
run had set and nothing ever cleared. The suppression exists for a real reason —
between `DONE` arriving and the refetch landing, the transcript still ends with
the user's message, and re-arming there loops the spinner — but a boolean makes
it permanent for the life of the thread.

It is now keyed on `buildTranscriptSignature(count, lastMessageId)`: the
conclusion is scoped to the transcript it concluded. The **count** is the
load-bearing half — editing a prompt deletes every answer below it, so the
count is what changes when a rewritten question replaces an answered one whose
id it keeps.

Two rules follow:

- **Never re-introduce a plain boolean here.** Any conclusion about a run must
  name the transcript it applies to.
- **A new run-starting flow gets `onRerunStarted` plumbed to it**, the way
  `onRegenerate` already travels: controller → `use-virtualized-messages-controller`
  → `VirtualizedMessageItem` → `MessageBubble` → the action.

The signature alone cannot rescue every case: editing the sole user turn of a
two-message thread returns the transcript to the same count and id it had when
the run was concluded. That case is covered only by the explicit callback, which
is why both exist.

## A blocked connect-src fails silently (2026-08-28)

`ep1/ep2.adtrafficquality.google` — AdSense's invalid-traffic beacon — was
blocked by our own CSP on the live site while ads rendered normally. Nothing
looks broken from the page: ads still appear, and only the browser console says
anything. What is lost is the signal Google uses to separate real traffic from
fraudulent traffic, which protects the ad account.

It reports over **four** directives — `img-src` (a `/pagead/sodar?...` pixel),
`script-src` (`sodar2.js`), `connect-src` (a fetch) and `frame-src` (an
invisible iframe). Each was found only after the previous one was unblocked,
because the browser reports whichever the beacon reaches first: fixing two of
them and reloading looks like a fix and is not. **Adding a Google ad host to one
directive is rarely finished** — check the console again after every round.

`script-src` matters in development only. Production has `strict-dynamic`, under
which the nonce-trusted AdSense loader vouches for what it inserts; development
has no such help, so without the host the console fills with blocked-script
errors that read like a broken ad integration.

Like every other ad host it is added only when AdSense is actually enabled, so
an install serving no ads does not widen its policy.

Check the browser console against the real site after any CSP change.
`script-src` is exempt from this class of bug in production only because
`strict-dynamic` lets the nonce-trusted loader vouch for what it inserts —
`connect-src`, `img-src` and `frame-src` get no such help.

## `beforeInteractive` breaks hydration in the head (2026-08-28)

`next/script` with `strategy="beforeInteractive"` emits an inline
`(self.__next_s=...).push(...)` element on the **server** and renders **nothing**
on the client. The server `<head>` therefore carries one more child than the
client's, and React aligns every following sibling against the wrong node.

It surfaced as the GTM bootstrap being reconciled against the AdSense loader —
a hydration error naming a `pagead2.googlesyndication.com` `src` that the
analytics component does not contain, which sends you looking in the wrong file.

Every tag in `AnalyticsHead` is `afterInteractive`, which is what Next's and
Google's own GTM integration uses. A test asserts the strategy so it cannot be
quietly raised back for "earlier measurement".

The general rule for this `<head>`: a component rendered there must produce the
**same number of children** on the server and the client. `AnalyticsHead` and
`AdSenseHead` both return `null` when unconfigured, which is safe — the count
matches on both sides. A strategy that renders on only one side is not.

## Deep research words in 13 languages (2026-12-17)

Every Deep research, search provider and catalogue text uses the terms of
[`context/glossary-deep-research-languages.md`](../../context/glossary-deep-research-languages.md): one word per concept per
language, and money is always "credit", never "balance". Change the glossary and every locale file in the same commit.

## Smart Router → Assistant models: Deep research planner and notes (2026-12-17)

Two more sections on the Assistant models tab, `RESEARCH_PLANNER` and `RESEARCH_NOTES`, rendered like `RESEARCH_VALIDATION`:
the model is picked with the shared `ModelPicker` (rule 71; rules in `ASSISTANT_ROLE_PICKER_RULES`, Gemini and Ollama Cloud only),
a role with no rows is filled with the default models again at the next boot, so to stop a step use the research settings `research.deepPlanner.enabled` / `research.deepNotes.enabled`. Texts: `researchPlanner*` and `researchNotes*` in `smart-router-admin-translations.ts`
(13 locales). The 30 `research.deep*` registry settings get their admin text in
`lib/i18n/locales/registry-setting-text/research-deep-planner.ts` and `research-deep-notes.ts`, and the guard
`registry-setting-text-guard.test.ts` reads `deep-planner.settings.ts`.

## Smart Router → Assistant models: the harness council (ADR-223, 2026-11-27)

The Assistant models tab renders one `smart-router-assistant-role-section.tsx` per role. `HARNESS_COUNCIL` comes first
(`ASSISTANT_MODEL_ROLE_HARNESS_COUNCIL`), with `asksAllInParallel` so no row is badged "First choice": every enabled
model is asked at once and the majority decides research. Copy `harnessCouncilTitle/Description/Empty` in all 13
locales (`smart-router-admin-translations.ts`). Same GET/PUT `/routing/assistant-models/:role` as the other roles.

## Model prices: `/admin/smart-router/model-costs`

The operator surface for `ModelCostVersion`. Linked from the Smart Router admin
page header and from the admin sidebar (`nav.adminModelCosts`); gated on
`Permission.ADMIN_MODELS_MANAGE` — the permission the BACKEND enforces, not the
parent page's `ADMIN_ROUTING_MANAGE`, or a routing manager would reach a page
that 403s on every call.

- Controller hook `useModelCostsPage` composes `useModelCostCatalog`,
  `useModelCostFilters`, `useModelCostEditDialog` and `usePublishModelCost`.
  Counts come from the WHOLE catalogue, never the filtered rows: filtering to
  PUBLISHED must not report that zero models are on a fallback.
- **Money is integer micro-USD per million tokens, end to end.** It is formatted
  only at render, in `utilities/model-cost.utility.ts`, by moving the decimal
  point through STRING slicing. `value / 1_000_000` plus `toFixed` is banned
  here: `0.07 * 1e6` is `70000.00000000001`, and a rate that renders as $2.50
  while the wallet charges 2_499_999 is a lie the operator cannot see. Round
  trips are unit-tested.
- A missing rate renders as "No rate", never `$0.00` — an unpriced model is
  refused, not free.
- The edit dialog's form is seeded ONCE from the row, so `ModelCostEditForm` is
  mounted with `key={provider:modelKey}`. Without that key, reopening on a
  different model publishes the previous model's rates under the new key.
- The page edits input, output, cached input and **audio input** rates (2026-11-29). The audio field is sent with every
  publish as integer micro-USD, `null` when empty (never `0`, which would make audio free); the table shows "No rate" for a
  model with none. Keys: `adminModelCosts.table.audioInputRate`, `adminModelCosts.form.audioInputRate`,
  `adminModelCosts.form.audioInputHelp`. The form also edits **cached audio input** (2026-11-30, same rules, no table
  column).
- **A stand-in price is never a form value (2026-11-30).** A `PROVIDER_FALLBACK` row holds another model's rates: the
  form starts empty, `ModelCostStandInNotice` shows them as text, and `isMissingOwnRates` keeps Publish disabled for a
  stand-in or unpriced row until input and output are typed. Never pre-fill from a row whose `pricingSource` says the
  rates are not the model's own.
- Publishing mints a new immutable version and pins the model as an admin
  override; the help text says so, because automated sync will then never
  refresh it.

## Credit / Included badge and the Model exposure panel (2026-10-02)

- "Credit" on Model Prices and Model exposure is derived, never stored per model:
  `utilities/model-billing.utility.ts` mirrors auth-service `isMeteredProvider`
  (local exempt → connector roll-up "any ENABLED connector isPayAsYouGo" →
  `PAYG_DEFAULT_PROVIDERS`). Change it on the provider's connector switch.
- `useProviderCreditPolicy` reads every page of `GET /connectors` (limit 100);
  one default call returns 20 rows and silently mislabels credit models.
- `DataTable` passes `tableColumns` (all columns) to `ResponsiveTable`; before,
  the mobile-title column vanished from every desktop table.
- Model exposure = cards on `touch:`, sticky-header table on a mouse, 50 rows per
  "Show more", filters in a bottom sheet on touch, sticky bulk bar. Copy lives in
  `adminConnectors.exposureUi` (`locales/model-exposure-ui-translations.ts`).
- Kind column, "Not offered in chat" + sync reason, and a per-row "Why hidden?" dialog (`GET /connectors/model-visibility`, fetched only while open); an expose that includes non-chat models shows a `notInPicker` warning (2026-11-22). Copy: `adminConnectors.visibility` (`locales/model-visibility-translations.ts`).
- Doc: `docs/05-frontend/admin-model-billing-and-exposure.md`.

## One line per user row, a delete that asks, a download with the session (2026-12-03)

- **`/admin/users` rows** keep View details and a More menu (`user-row-actions.tsx`); every other action is a menu
  item with the same capability or permission gate. A new row action goes in the menu, never as another button (seven
  buttons made 221px rows and 72px (en) / 144px (ar) of sideways scroll at 1440). Username and email wrap, so a
  long one cannot push the table sideways.
- **A menu item that opens a dialog** runs through `useMenuAction` (`hooks/common/use-menu-action.ts`): put
  `triggerRef` on the trigger, `onCloseAutoFocus` on the content, and call `runAfterClose` from `onSelect`. Opening
  the dialog straight from `onSelect` leaves focus on `<body>` after it closes.
- **Deleting a file asks first** (`useFileDeleteConfirm`, `ConfirmDialog`); an archive's text says its extracted files
  go too. A new file delete entry point goes through the same hook.
  `ConfirmDialog` wraps its description anywhere: an unbroken file name overflowed the dialog by 222px.
- **An API download is never a plain link.** The file routes need the Authorization header, so an `<a href="/api/...">`
  answers 401. Fetch with `useFileDownload` (or `filesRepository.downloadBlob`) and save with `saveBlobDownload`,
  which retypes bytes a browser would render. Gmail attachments (`gmail-attachment-row.tsx`) do this.

## Admin per-user statistics modals: `/admin/users` (2026-09-06)

Two per-row menu items on the users table, each opening a read-only modal.
Components live in `components/admin/user-statistics/`; open state and the
permission flags come from `useUserStatisticsDialogState`, composed into
`useUserTableState` so `UserTable.tsx` still calls exactly one controller hook.

- **Usage & consumption** — `GET /admin/users/:id/usage-statistics`, gated on
  `Permission.ADMIN_USAGE_VIEW`; also shows `providerCost` (2026-12-24: this month's platform cost and the plan ceiling, admin only).
- **Subscription & billing** — TWO queries rendered as one modal:
  `GET /admin/users/:id/plan-overview` (auth-service) and
  `GET /admin/billing/users/:id/subscription` (payment-service), both gated on
  `Permission.ADMIN_PLANS_MANAGE`.

Five things here are easy to get wrong:

1. **Neither item may be gated on the page's permission.** The page is gated
   on `ADMIN_USERS_MANAGE`; none of the three endpoints is. Gating a control on
   the parent page's permission hands a user-manager a control that 403s on every
   click — the same trap the model-costs page hit. `user-table.test.tsx` asserts
   each item's visibility against its own permission, including the case of an
   actor holding `ADMIN_USERS_MANAGE` alone.
2. **`nextRenewalAt: null` means "will not renew", never a blank.** A cancelled
   subscription still carries a `currentPeriodEnd` — there it means when access
   stops, not when money moves — so rendering that date would tell an operator a
   churned customer is about to pay again.
3. **`creditsByMonth` is empty on every install with no `CONSUMPTION` ledger
   rows**, which is the default. It renders "No credit consumption recorded",
   not a spinner and not a fabricated `0.00` row. `subscription: null` is the
   same kind of answer: an ordinary free account, not an error.
4. **Micro-USD arrives as a decimal STRING** (`consumedMicroUsd`) because it is a
   server-side `bigint`. Render it with `formatMicroUsd`, which walks it through
   `BigInt`; never parse it into a float. Minor units go through
   `formatMinorAmount`, and `totalPaidMinor` is a list per currency that is
   never summed across currencies.
5. **Both dialog bodies are mounted with `key={user.id}`.** Without the key,
   reopening the modal on a second row shows the first row's figures under the
   new name until the refetch lands.

The subscription modal reports ONE loading and ONE error state for its two
queries. Rendering the plan half while the money half is still failing reads as
"this user has never paid", which is a different claim from "we could not ask".

## AdSense script vs verification vs ad units (2026-09-01)

An AdSense "low value content" rejection traced back to `AdSenseHead` being
mounted in the ROOT layout (`app/layout.tsx`), with no pathname check —
`(auth)`, `(portal)`, and `(payment)` all render through the root layout, so
the ad loader script executed on login, chat, billing and settings. A
pathname-aware hook (`useAdSenseScript` / `shouldLoadAdSenseScript`) already
existed but was never wired into anything actually mounted — dead code
guarding nothing. Comments across the codebase claimed "the script only ever
lives in the marketing layout," which was aspirational, not true.

Fixed by splitting into three independently-gated pieces (see
`docs/03-architecture/adsense-eligibility.md` and
`rules/38-adsense-eligibility-and-low-value-content.md`):

- **Verification** (`<meta name="google-adsense-account">`) stays in
  `AdSenseHead`, now mounted only in `(marketing)/layout.tsx`.
- **The loader script** moved to `AdSenseScriptLoader`, a client component
  that re-derives pathname eligibility via the (previously-dead)
  `useAdSenseScript` hook. `reviewMode` no longer bypasses eligibility — a
  page the reviewer should never see monetized on must not carry the loader
  either, verification or not.
- **Manual ad units** (`AdUnit`) were already correctly gated; unchanged.

`app/__tests__/adsense-route-boundary.test.ts` asserts the route boundary
structurally (reads each layout's source, fails if AdSense is referenced
outside `(marketing)`) — a regression here fails on exactly the bug that
caused the rejection, not on a behavioral edge case a future refactor might
miss.

**A raw `<script src>` rendered from a client component is hoisted to the
real `document.head` by React regardless of where in the tree it renders**,
and is NOT removed on unmount. This broke a first draft of
`adsense-script-loader.test.tsx`: `@testing-library/react`'s `render()`
mounts into real jsdom, so a script asserted-absent in one test could still
be the leftover DOM node from an earlier test in the same file (jsdom is not
reset between `it()` blocks). Use `renderToStaticMarkup` for this component's
tests instead — it never touches the real document.

Public chat shares also got a **temporary, blanket kill switch**
(`CHAT_SHARE_REVIEW_LOCKDOWN_ENABLED`,
`constants/chat-share-review-lockdown.constants.ts`) that overrides the
existing per-snapshot `adsEligible`/`indexEligible` system to `false`/excluded
everywhere (ads, indexing, sitemap, RSS) for the AdSense review window —
`/rss.xml` in particular is served by a SEPARATE implementation
(`global-rss.service.ts`) from the per-locale feeds (`rss.service.ts`); both
needed the same guard, and missing the second one was caught only by running
the full test suite, not by reasoning about the call graph.

## The composer row and the model picker (2026-09-10)

Three traps in the row under the textarea, all of which shipped as bugs first.

**No control in that row is `flex-1`.** They are `shrink-0` with declared
widths, and the ROW is the `flex-1` element. A `flex-1` control shrinks below
its own content when space runs out: once the model trigger showed a name, the
research select rendered as `N…` in about 90px on a 375px screen. Overflow is
answered by the row scrolling sideways, which costs the conversation no height.
`chat-surface-layout-contract.test.ts` reads `model-selector.tsx` and
`composer-research-chip.tsx` for this, not just the toolbar file. (`research-toggle.tsx`, the old select, had no
importer and was removed on 2026-12-17; the dropdown is `composer-research-panel.tsx` everywhere.)

**cmdk's `Command value` is the HIGHLIGHT, not the selection.** Setting it is
what makes the model list scroll to the current choice — the picker opened at
scroll position zero over 173 models until `use-model-picker.ts` started seeding
it on open. Seed on open only; after that the highlight belongs to the keyboard.
Item values are the option's own value, with the label in `keywords`.

**Never bound a list inside a dialog with `dvh`.** A viewport fraction cannot
see the header, search box and footer around it. `CommandList` ships
`max-h-[min(300px,55dvh)]`, which pushed the picker's footer out through the
bottom of the sheet on a 500px-tall viewport. Use `flex-1 min-h-0 max-h-none`
against a parent that is itself a flex column — a block wrapper gives the child
nothing to stretch against, and its last element is silently clipped.

Full rule: `rules/40-chat-surface-layout-and-composer.md` §§11-15.
Decision: `docs/13-adr/adr-090-model-picker-opens-at-the-current-choice.md`.

## The chat surface has no pixel heights (2026-09-10)

`/chat/[threadId]` is header + transcript + composer, and **only the transcript
grows**. The page column is `flex flex-col` with `h-full min-h-0`; header and
composer are `shrink-0`; the transcript is `flex-1 min-h-0 overflow-hidden`.
Drop the `min-h-0` and the transcript refuses to shrink below its content and
pushes the composer off the bottom of the screen — that is the symptom, every
time.

The composer used to be a fixed 200 px panel with a mouse-only drag handle
(`useResizableComposer`, `COMPOSER_DEFAULT_HEIGHT`, `--composer-h`). All of that
is deleted. Height now comes from the content, bounded by `COMPOSER_MIN_ROWS`
and `COMPOSER_MAX_ROWS`, via the shared `RichPromptTextarea`.

Three things to know before touching it:

1. **Do not write a second autosize hook.** `useRichPromptTextarea` measures
   `scrollHeight` and clamps by rows. It already exists and the compare panel
   already uses it. Pass different `minRows`/`maxRows`; pass `resize-none` in
   `className` if the native drag handle would hurt the surrounding layout.
2. **Do not make the composer `position: fixed`.** It looks like a floating card
   and is a normal flex child. That is deliberate: in flow, the transcript
   shrinks by exactly the composer's height for free. Fixed would cost a
   measured clearance and put it under rule 36's registry rules.
3. **Do not render two control rows and hide one with `md:hidden`.** That mounts
   every picker and its queries twice. The variant is chosen once in
   `useMessageComposer` from `useMediaQuery(MEDIA_QUERY_LG_UP)`.

Canonical: [`rules/40-chat-surface-layout-and-composer.md`](../../rules/40-chat-surface-layout-and-composer.md) ·
[`docs/05-frontend/chat-surface-layout.md`](../../docs/05-frontend/chat-surface-layout.md) ·
[ADR-088](../../docs/13-adr/adr-088-composer-auto-height-replaces-drag-resize.md)

## The in-chat archive password prompt (batch A3, 2026-09-24)

`ArchiveAttachmentCard` (rendered by `MessageAttachmentItem` under a sent
message) shows an "Enter password" button whenever `rejection.reason` is
`ArchiveRejectionReason.Encrypted` or `PartlyEncrypted`. It opens
`ArchivePasswordDialog`, which follows `MediaRecordingConsentDialog`'s pattern
on purpose — a controlled `Dialog`, a `data-testid` per part, a plain
Cancel/primary footer — rather than inventing a second inline-prompt shape.
That dialog was the only other "ask before an action" prompt already in chat.

- **All state lives in `useArchivePasswordPrompt`** (`hooks/files/`), not in
  the dialog or the card: open/closed, the one controlled password field, and
  an `ArchivePasswordPromptStatus` (Idle/Submitting/WrongPassword/
  AttemptsExceeded/Error). The dialog and card are pure props-in, JSX-out —
  rules/03's TSX-components-only line applies here like everywhere else.
- **Wrong-vs-exceeded is decided by claw-file-service, never counted in the
  browser.** A 200 whose fresh listing is still `Encrypted` is
  `WrongPassword` (offer another try); a 400 with `code:
ARCHIVE_PASSWORD_ATTEMPTS_EXCEEDED` (`ARCHIVE_PASSWORD_ATTEMPTS_EXCEEDED_CODE`
  in `constants/archive.constants.ts`) is `AttemptsExceeded` — terminal, no
  more input offered. Do not add a client-side attempt counter; the server's
  `ARCHIVE_PASSWORD_MAX_ATTEMPTS` (3) is the only cap that matters.
- **The password is cleared from state on every outcome** (right, wrong, or
  error) and is never put in the query cache, a toast, or a log call — see the
  non-leakage tests in `use-archive-password-prompt.test.tsx` and
  `archive-password-dialog.test.tsx`, which serialize actual call arguments
  and DOM output rather than asserting by code review alone.
- **i18n**: `files.archive.password.*` in all 13 locales
  (`i18n.types.ts` + every `lib/i18n/locales/<code>.ts`); the existing
  `files.archive.rejected.encrypted`/`partlyEncrypted` copy was also rewritten
  in all 13 locales — it used to say password-protected archives "are not
  supported yet", which stopped being true this batch.

Backend: `apps/claw-file-service/CLAUDE.md` → "The in-chat password prompt
(batch A3)" · [ADR-114 addendum](../../docs/13-adr/adr-114-seven-zip-wasm-for-every-archive-format.md).

## Chat markdown parses an HTML allowlist (2026-09-25)

Models write `<details><summary>الإجابة</summary><strong>B</strong></details>`
for quiz answers; it used to reach users as raw tag text. `MarkdownRenderer`
(`lib/markdown/markdown-renderer.tsx`) now runs `rehype-raw` →
`rehype-sanitize` → `rehype-highlight` — **that order is load-bearing**.

- The schema is `MARKDOWN_SANITIZE_SCHEMA` in
  `constants/markdown-sanitize.constants.ts`: markdown/GFM output tags plus
  `details summary strong b em i br sub sup kbd mark`. No `style`, no `class`
  (except GFM/`language-*`), no `on*`, no iframe/object/svg/form; `script`,
  `style` and `iframe` drop with their contents. Widen it only with a matching
  XSS test in `lib/markdown/__tests__/markdown-renderer-html.test.tsx`.
- Ids survive only with the `user-content-` prefix and clobbering is off —
  re-prefixing would break GFM footnote links; allowing bare ids lets a model
  clobber `window` globals.
- This one renderer serves every chat mode (bubble, compare, parallel,
  escalation, judge, answer dialog, admin feedback). `PublicMarkdownRenderer`
  (share pages) deliberately parses **no** HTML — do not add `rehype-raw` there.
- **A picture in answer text is loaded only when it is our own file** (`ownImageUrl`: an `/api/` path or the API
  origin). An answer can be steered by a page it read, so any other address gets no `<img>`, no request and no link,
  only a note with its description or host. Share pages load none and leave out a picture with no description. Guard:
  `components/chat/__tests__/answer-remote-image.test.tsx`.
- `details`/`summary`/`kbd`/`mark` have styled components in
  `markdown-components.tsx` (theme tokens, logical properties for RTL).
- **Citations (ADR-133, rule 41 §16).** `MarkdownRenderer` takes `citations`;
  when non-empty a remark stage (`remarkCitations`, before every rehype plugin)
  rewrites text-node `[n]` into `#cite-n` links. The sanitizer must keep those
  fragment hrefs (`citationIndexFromHref` also accepts `#user-content-cite-n`),
  and `Anchor` renders `CitationLink` from `CitationsContext` (http(s) only).
  The memo comparator checks `content` plus citations by index and url — keep
  it, or every answer re-parses on each keystroke.

## The chat's saved card and its deep links (2026-09-30, ADR-134)

An answer with `metadata.contextSave` renders `ContextSaveCard`
(`components/chat/context-save-card.tsx`, one controller hook
`useContextSaveCard`, reader `contextSaveOfMessage`). The "which pack?" choices
call `POST /chat-messages/:id/context-save`, then `invalidateThreadMessages` —
the card always re-renders from the stored record, never from local state.
`ContextSavePackOptions` shows a button per pack up to
`CONTEXT_SAVE_PACK_BUTTONS_MAX` (3) and one `DropdownMenu` above that (the
server offers up to 20). It is a menu, not a `Select`: picking saves at once.
A context pack's `scope` is a `Select` over `ContextPackScope`
(USER/WORKSPACE/PROJECT/THREAD, the only values memory-service accepts), never
free text.
Failure reasons are `chat.contextSave.reasons.{PLAN,LIMIT,UNAVAILABLE}`; the
route's codes map in `api-error-message.utility.ts`. Deep links use the params
in `constants/deep-link.constants.ts`: `useMemoryPage` opens `?memoryId=` in the
editor once (`useMemoryDeepLink`), `useContextPage` seeds `selectedPackId` from
`?packId=`. Both read `useSearchParams` — tests of those hooks must mock
`next/navigation`.

## A sent image that cannot load becomes a file card (2026-09-25)

`AttachmentThumbnail` (via `useAttachmentThumbnail`) has three states:
loading placeholder → image → `AttachmentUnavailableCard` (icon + filename +
`chat.attachment.unavailable`). It goes unavailable when the authenticated
download fails (404 past retention, 401, network — the old
`useAuthenticatedImage` swallowed these and spun forever) **or** when the
`<img>` fires `error` (bytes that do not decode: HEIC on Chrome, an HTML
error page with 200). Never render an `<img>` for an attachment without an
`onError` fallback. `useAuthenticatedImage` is still used by
`image-generation-bubble.tsx` only.

## A failed file's `extractionError` is never shown raw (2026-09-29)

`extractionError` is file-service's English sentence. The composer chip shows
a localized detail picked by CODE (`extractionErrorDetailKey`,
`utilities/extraction-error.utility.ts`): the video
`extractionMetadata.media.failureReason` → `mediaUi.attachmentState.failureDetail.*`,
an archive `ZIP_…:` / `ARCHIVE_…:` prefix → `files.archive.rejected.*`, a PDF `PDF_EMPTY:` /
`PDF_TEXT_NOT_STORED:` prefix → `failureDetail.pdfEmpty` / `pdfTextNotStored`, anything
else → `failureDetail.generic`. A new backend code needs a map entry in
`constants/extraction-error.constants.ts` plus the key in all 13 locales of
`media-ui-translations.ts` and `i18n.types.ts`.

## A refused upload says why, in the reader's language (2026-12-03)

`fileUploadErrorKey` (`utilities/file-upload-error.utility.ts`, constants in `constants/file-upload-error.constants.ts`) turns
what file-service (and plugin-service, workspace-service) answer into one key: `ANTIVIRUS_UNAVAILABLE` (503) →
`files.antivirusUnavailable` (try again); `INVALID_MIME_TYPE` → `mediaUi.uploadRefusal.unsupportedType`;
`FILE_SECURITY_CHECK_FAILED` (422) → by the body's `reasonCodes` (ADR-262; `ApiClientError.reasonCodes`, kept on a 4xx and on
the 503, strings only): `antivirus_scan` → `infected`, `magic_bytes` / `dangerous_extension` / `double_extension_attack` →
`unsupportedType`, `antivirus_unavailable` and `antivirus_unexpected_response` (a scanner reply that was neither OK nor
FOUND) → the try-again key, anything else → `rejected`; a scanner outcome wins over `magic_bytes` in a mixed list. The code
`antivirus_scan` is its name only (no reply), so only an older backend's scan with no verdict (`antivirus_scan:
unexpected_response` in the message) is still told apart by searching the message. An older backend sends no `reasonCodes`: the whole decision then
reads the same stable names out of the message. The message is never shown (it can carry a signature name). The chunked
upload codes `CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE` (413) and `CHUNKED_UPLOAD_TOO_MANY_SESSIONS` (429) map to
`mediaUi.uploadRefusal.chunkedExceedsDeclaredSize` / `chunkedTooManySessions` (composer, Files page, mask editor through
`resolveApiErrorMessage`); `SCAN_PAYLOAD_TOO_LARGE` is internal and not mapped.
`resolveApiErrorMessage` calls it, so the composer chip, Files page toast and mask editor are covered; the feedback
attachments hook and `pluginImportErrorKey` call it directly; a failed workspace upload action's `errorMessage`
(`FILE_SECURITY_CHECK_FAILED: ...` / `ANTIVIRUS_UNAVAILABLE (503): ...`) goes through `localizeUploadErrorText` in
`WorkspaceActionRow`. Highlight keeps its own `HIGHLIGHT_UPLOAD_*` codes. Copy lives in `media-ui-translations.ts`
(`mediaUi.uploadRefusal.*`, 13 locales, never a host or a signature). A new upload surface routes its error through
`resolveApiErrorMessage` or this function and never prints `error.message`.

Review fixes (2026-12-03, `2026-12-03-frontend-review-fixes.md`):

- **Upload surfaces never show server text.** `resolveApiErrorMessage(error, t, fallback, { uploadSurface: true })` reads a
  4xx it has no sentence for as `fallback` (the composer chip and its toast pass it with `files.fileUploadFailed`);
  `localizeUploadErrorText(text, t, true)` does the same for a stored text that starts with an unmapped code, and
  `WorkspaceActionRow` passes `true` for `WORKSPACE_UPLOAD_ACTION_TYPES` (Drive, OneDrive, SharePoint uploads) only. Other
  callers of both functions are unchanged. `classifyUploadError` sets the chip state `Unsupported` for 415 and for any refusal
  the shared mapper reads as `unsupportedType` (400 `INVALID_MIME_TYPE`, a 422 magic-bytes / extension refusal), so the state
  word matches the sentence.
- **Chunked upload.** `use-chunked-upload` no longer retries a chunk the server refused with a 4xx other than 408 and 429
  (`isFinalChunkFailure`, `CHUNK_RETRYABLE_CLIENT_STATUSES`): the user sees a 413 at once, not after 4 attempts and the
  backoff. That 4xx (and a refused completing call) also DELETEs the server session and forgets it, so a refused upload does
  not hold one of the few open sessions for 24 h and the "Finish or cancel one" sentence stays true; a flaky network keeps the
  session and the next call for the same file resumes it.
- **Plugin import** lists no `FILE_SECURITY_CHECK_FAILED` / `ANTIVIRUS_UNAVAILABLE` entry any more: they fall through to the
  shared mapper, so a plugin archive can say infected, unsupported or try again.
- **`/agent/pair?code=`** shows only a code shaped `ABCD-EFGH` (`normalizeDeviceUserCode`, the agent-service pattern, trimmed
  and upper-cased); anything else is the expired state, and the code element breaks long words.
- **`MemoryCard`'s switch** is named `memory.enabled` and `aria-describedby` points at the memory text, whose id comes from
  `useId` (two cards of one memory never collide).

## Inpainting mask editor (2026-09-29)

Image tile in the composer tray offers "Mask edit" -> `MaskEditDialog` (canvas, brush size, erase, clear; pointer, touch, keyboard: Space toggles painting, arrows move, Shift x5). `useMaskEditor` paints a layer the size of the SOURCE image; `exportMask` writes the backend convention (painted = alpha 0, unpainted = opaque, threshold 128) via `paintLayerToMaskPixels`. `useMaskEditorDialog` uploads the PNG through `filesRepository.uploadFile` with `purpose: FilePurpose.ImageMask`, so the file library does not list it; `useComposerMaskEdit` keeps one mask, moves the source to `fileIds[0]` (the pipeline edits `imageFiles[0]`) and hands `maskFileId` out once on submit (5th `onSend` arg -> `CreateMessageRequest.maskFileId`). A 422 becomes an assistant message with metadata `image_mask_refusal`, rendered by `ImageMaskRefusalNotice`; the same notice also explains `IMAGE_TOO_MANY_REFERENCES` (names the maximum from metadata `refusalMax`, keys `tooMany` / `tooManyNoMax`) and `IMAGE_GENERATION_DISABLED` (`picturesOff`); every code also maps in `api-error-message.utility.ts`. Keys: `chat.maskEdit.*` (13 locales). Only OpenAI honours masks. A finished generated-image card offers "Edit a region": the composer registers its `openEditor` in `useComposerRegionEditStore` (`useRegisterComposerRegionEdit`), and `useGeneratedImageRegionEdit` calls it with the file id from the asset's download path; no registered composer (Compare page) means no button. Not browser-verified.

## "Video note" means the in-app recorder (2026-12-04)

A stored video is labelled by `getVideoLabelKey(filename)` (`utilities/media-recording.utility.ts`): "Video note" only
for the recorder's `video-note-` name, "Video" (`chat.attachment.video`) for link downloads and uploads. Never label by
MIME type alone: a video downloaded from a pasted link read as the user's own note. Feature-page screenshots outside
`public/marketing/app/` go in `MARKETING_SCENES` with their true size (`linksScene`); `marketing-scenes.test.ts` reads
it from the file.

## Media in a reply (2026-12-24)

- A reply with `metadata.turnIntent.kind === 'AUDIO_SPEECH'` shows its player at once (`message-speech-request.tsx`):
  Play, and Download when the audio exists. Nothing is made or charged before Play. A finished reading replays.
- A video card shows a poster (a frame a third of the way in, `use-video-poster-frame.ts`), on both video players.
- A failed status read is temporary, switched off or gone (`resolveVideoProjectReadFailure`); a final card says
  nothing about it. Never tell the user to reload.
- The stored "Your video is planned" line is hidden once the video is ready, failed or stopped. Its 13 copies are in
  `video-project-planned-lines.constants.ts`; a test compares them with chat-service.
- Composer: the recorder stays outside the scrolling part of the toolbar, so a 390px phone always reaches it.

## Video generation bubble (ADR-137)

A message whose `metadata.type === 'video_generation'` renders `VideoGenerationBubble`
(`components/chat/video-generation-bubble.tsx`, states: loading, completed, error, cancelled).
`repositories/video-generation/` calls `GET /videos/:id`, `POST /videos/:id/retry` and
`POST /videos/:id/cancel`; `use-video-generation-listener` polls every 4 s, capped at 225
polls, no SSE. The clip is fetched with the session token (`use-authenticated-video`).
Model detection (`constants/video.constants.ts`) mirrors the regexes in
`@claw/shared-utilities/video-generation`, which is not browser-safe: change both together.

## Prompt library (ADR-138)

Composer button `PromptLibraryButton` opens `PromptLibraryDialog` (`components/chat/prompt-library/`): list, create/edit form, fill-variables step. State lives in `usePromptLibraryController`; data via `hooks/prompt-library/` against `/chat-prompt-templates` (cursor pages, 200 templates per user -> 409 `PROMPT_LIBRARY_FULL`). Keys: `promptLibrary.*` in all 13 locales. Live-checked 375/667/768/1280 (+ landscape), `ar` RTL, fr/ja/de: no overflow, no untranslated strings. The search input must stay `w-full` below `sm:` or it collapses to ~40px beside the two buttons. The dialog is portalled but still inside the composer `<form>` in the React tree, so `PromptLibraryDialog` stops `submit` propagation on `DialogContent` (else Save sends the draft). `PROMPT_LIBRARY_FULL` maps to `promptLibrary.limitReached` via `api-error-message.utility`; the list warns (`promptLibrary.nearLimit`) from 190 loaded prompts; tag chips accumulate across loaded pages.

## Public marketing: session-aware navbar and public feedback

- A marketing page's "open" button uses a `*_PORTAL_PATH` constant that must be a real page: take it from `ROUTES`.
  `marketing-portal-paths.test.ts` checks every one against the `page.tsx` files.

Marketing pages stay public and static. The `(marketing)` layout reads no cookies, no auth store and
never redirects (`app/__tests__/marketing-layout-static.test.ts` enforces it), so the HTML a crawler
gets is always the signed-out one.

- **Navbar session check** — `MarketingAuthActions` uses `useIsSignedIn()` (`hooks/auth/`), a
  `useSyncExternalStore` over the existing `useAuthStore` with a server snapshot of `false`.
  Signed-out is the server and hydration render; the swap to a `Chat` link (`ROUTES.CHAT`, label
  `nav.chat`) happens after hydration with no network call. On desktop the signed-out pair stays in the
  grid cell (`invisible`, `aria-hidden`) so the bar does not shift. Footer links are unchanged.
- **Feedback entries** — header, mobile menu and footer buttons call `useFeedbackDialogStore.openFeedback`
  (label `feedback.launcher.ariaLabel`). `MarketingFeedbackReporter` mounts in the marketing layout and
  loads `FeedbackReporter` through `next/dynamic` only once the store is open.
- **One dialog, two modes** — `FeedbackDialog` picks by session: signed in renders
  `FeedbackMemberDialog` (guarded `POST /feedback`, unchanged); signed out renders
  `FeedbackPublicDialog`: required name and email (zod, translated errors), no screenshot or attachment
  controls, and a `website` honeypot (aria-hidden, tabindex -1, autocomplete off).
- **Public API** — `feedbackPublicRepository` does a bare `fetch` to `POST /api/v1/feedback/public`
  with `credentials: 'omit'` and no Authorization header (the axios client would attach a token and
  try a refresh/redirect on 401). `usePublicFeedbackForm` maps 429 to `feedback.errors.rateLimited`,
  400 to `feedback.errors.checkFields`, anything else to `submitFailed`
  (`utilities/feedback-error-key.utility.ts`). The typed email is never stored or logged.
- **Log out in the navbar** — when signed in, `MarketingAuthActions` also shows `auth.logout` next to Chat
  (desktop and mobile menu). It calls the portal's own `useLogout(null)` (API call, `clearAuth`, query
  cache clear); `null` skips the redirect to `/login`, so the visitor stays on the public page and the
  bar swaps back to Register + Sign in with no reload.

## Sign-up errors: one surface, one code each (2026-10-02)

- `classifySignupFailure` / `resolveSignupFailureCopy` / `resolveSignupFieldErrors`
  (`utilities/signup-failure.utility.ts`) map every `/auth/register` code (table in
  `apps/claw-auth-service/CLAUDE.md`) to `auth.signup.*` keys. The backend message is
  never rendered (rules/43 §2). Unknown codes and 5xx are `UNKNOWN`.
- **One error surface:** `SignupFailureAlert` inline. `useRegister` shows no error
  toast. Do not add one back — the toast plus the box was the duplicated message.
- Server field errors land on the field via `form.setError(field, { type: 'server' })`.
  Phone's live format check is `PhoneInput`'s own `invalidLabel`; only a `server`
  phone error renders below it, so the same problem never shows twice.
- `register.schema.ts` messages are i18n **keys**; the form renders `t(message)`.
- `ApiClientError.requestId` carries `x-request-id` (kept on 5xx too). The alert shows
  it small and copyable only for `UNKNOWN` and `ACCOUNT_SETUP_FAILED`.
- `PhoneInput` now emits `''` when no digits are typed (`toOptionalE164`), so an
  untouched optional phone no longer fails as a bare dial code.
- `verificationEmailSent: false` → `/check-email?delivery=failed` shows a warning, and the subtitle does not claim the
  email was sent (`resolveCheckEmailSubtitleKey`). An accepted resend ends both.

## A 429 on sign-in / sign-up says how long (rules/58, 2026-10-02)

- `ApiClientError.retryAfterSeconds` is parsed from the `Retry-After` header
  (`parseRetryAfterSeconds`, seconds or HTTP-date).
- `utilities/rate-limit.utility.ts`: `isRateLimitedError` (code `RATE_LIMITED`, or a
  bare 429 from nginx; a 429 with ANOTHER code keeps its own copy),
  `resolveRateLimitMessage` (minutes rounded UP → `auth.rateLimit.tryAgainInMinutes`
  / `tryAgainInOneMinute`; no header → `auth.signup.rateLimitedDescription`),
  `translateRateLimitError`. `resolveApiErrorMessage` uses it after the code map.
- Used by login (`LoginFailureReason.RATE_LIMITED`), sign-up, forgot password,
  verification resend and `/authorize/vscode` (now `useVscodeAuthorizationPage`).
  Failure copies carry `descriptionParams`; render `t(copy.descriptionKey, copy.descriptionParams)`.

## A picked model that failed (2026-10-02, ADR-151)

`metadata.pickedModelFallback` renders `PickedModelFallbackNotice` (translated "X failed, so Y answered", plus a
costlier line). A stored error with `errorCode PICKED_MODEL_FAILED` (or a provider failure on a MANUAL_MODEL
message, `offersPickedModelRecovery`) renders `PickedModelRecovery`: up to 3 buttons from `metadata.suggestedModels`
(else the picker's own models minus the failed one) that regenerate with MANUAL_MODEL + provider + model, and a
model picker. Copy: `pickedModel.*` in `picked-model-translations.ts` (13 locales).

## Admin usage analytics UI (2026-10-05)

Two surfaces read auth-service `GET /admin/users/:userId/usage-breakdown` and
`GET /admin/usage-analytics` (both `ADMIN_USAGE_VIEW`): the new section inside the per-user
"Usage and consumption" modal (`components/admin/usage-analytics/`) and "Platform usage" on
`/observability` (`components/observability/usage-analytics/`, rendered only when
`can(ADMIN_USAGE_VIEW)`). Period logic lives in `utilities/usage-analytics.utility.ts`: presets
apply at once, hours/custom dates/user id are a draft sent on Apply, the 90-day cap is validated
client-side AND enforced by the server. The query key holds the SELECTION, not computed dates,
so every refetch rebuilds the window from the clock. Text is under `usageAnalytics.*`
(`lib/i18n/locales/usage-analytics-translations.ts`, 13 locales). Runbook:
`skills/add-an-admin-usage-dimension.md`.

## Plugins: installs, Installed page, admin console (batch 2)

`/plugins` (Discover) and `/plugins/installed` are two routes joined by `PluginsNav`; `/admin/plugins`
is the `PLUGINS_ADMIN` console (catalog kill switches, per-tool disable, PluginSetting rows). The
install key is write-only: hook state only, cleared on close, never in a query key, toast or log.
Install is gated by `resolveInstallGate` (plan feature, `limits.maxInstalledPlugins`: `null`
unlimited, `0` disabled, absent = server decides); the server enforces it again. Plan caps use
`PlanNullableLimitField` so unlimited and 0 never read alike. Copy: `pluginsInstall.*` in
`plugins-install-translations.ts` and `pluginsStatus.*` in `plugins-status-translations.ts`. Admin setting
bounds equal the service ranges (a test reads the service file); a key call that fails after a
successful install is retried alone.
Full note: [`docs/05-frontend/plugins-installs.md`](../../docs/05-frontend/plugins-installs.md).

## Plugins: My MCP servers page

`/plugins/servers` (third `PluginsNav` tab) lists the user's own remote MCP servers. Contract used
(`/api/v1/plugins/servers`, normalised defensively in `utilities/plugin-servers.utility.ts`): `GET`,
`POST` (strict body: never send a field the DTO does not have), `PATCH|DELETE /:id`, `POST /:id/refresh`,
`POST /:id/approve-changes {toolsHash}`; the `MCP_*` codes map to text in `PLUGIN_SERVER_ERROR_KEYS`.
OAuth (installs and own servers): `usePluginOAuthSignIn` posts `.../oauth/start` with credentials and follows only an
`https` `authorizeUrl`; `PluginOAuthReturnNotice` reads `?connected=` on all three plugin pages (copy `pluginsOAuth.*`).
The plan cap comes from the
list answer (`limit`: number, `null` unlimited, `0` disabled, absent = no cap shown or enforced; the
server enforces it again). The header key is write-only: form state only, dropped after the create
call, never in a query key, toast or log. Add needs the risk consent box; every discovered tool starts
off and WRITE. Copy: `pluginsServers.*` in `plugins-servers-translations.ts` (13 locales).
Full note: [`docs/05-frontend/plugins-installs.md`](../../docs/05-frontend/plugins-installs.md).

## Plugins: the in-chat consent card

`PluginConsentPrompts` (mounted through `PluginPromptsHost`, see the next section) lists
`GET /plugins/consent-requests?conversationId=` (2 s, capped at 3 minutes, never open-ended) and renders a `PluginConsentCard`
per open request of that conversation only: Allow once, Allow for this chat, Always allow this tool, Deny. A DESTRUCTIVE tool asks every time:
the server sends `options.always` false for it, so only Allow once and Deny show, and `SCOPE_NOT_ALLOWED` (a refused
choice) reads as `pluginConsent.card.scopeRefused`, never a raw code. Deny takes first focus, Escape denies, the
arguments are scrubbed server-side and shown as `dir="ltr"` plain text. The buttons shown come from the
server's `options`; the countdown ends at `expiresAt` (the server has already declined by then). "For this
chat" grants are listed with Revoke on the Installed page (`PluginChatGrantsList`). Copy: `pluginConsent.*` in
`plugin-consent-translations.ts` (13 locales). The `plugin_consent_*` stream frames are an additive hint; the
card does not depend on them. Decision: [ADR-185](../../docs/13-adr/adr-185-the-in-chat-consent-card-parks-the-turn-on-a-stored-argument-bound-request.md).

## Plugins: platform connections in every chat (2026-12-23)

1. **One host, every surface.** `PluginPromptsHost` renders `PluginConnectPrompts` (connect card) and `PluginConsentPrompts`
   (allow card). It is mounted by the chat footer, the Compare page, the in-thread Compare panel and
   `OrchestrationPageShell` (all nine labs), each only while a run is pending. A new surface that runs a model mounts it too.
   `conversationId` is required (2026-12-25): a chat shows only its own cards, never another chat's of the same user. While a
   new run has no thread yet (`null`) the host asks nothing; both lists are asked and cached per conversation.
2. **Connect card** (`PluginConnectCard`, same look as the consent card): polls `GET /plugins/connect-requests` at the admin timings it reads once from `GET /plugins/connect-requests/timing`
   (defaults: 2 s for 180 s, then 5 s, stops at 660 s; nothing polls before the timings arrive), so a reload brings a waiting card back; the stream events are a hint only. Connect
   opens `about:blank` inside the click, then `location.replace(authorizeUrl)` after `POST .../decision` (https only);
   blocked popup gives an "open sign-in page" link. `nextStep` ENTER_CREDENTIAL opens `/plugins/connections`;
   NEEDS_ADMIN_SETUP is a plain failure. `reason` is a code mapped to a sentence, never model text.
3. **Consent wording** by risk: `pluginConnect.consent.readTitle / changeTitle / deleteTitle`.
4. **`/plugins/connections`** (third tab of the Plugins nav, also in the composer + menu and Settings): platforms by
   category, search, connected account, Connect, Disconnect (asks once), per-tool Ask/Always/Never and the "all reads" /
   "all changes" switches; a DESTRUCTIVE tool has no Always. An ordinary user never sees a platform an admin has not set up.
5. **`/plugins/connected`**: the provider's landing page; it tells the opener over a same-origin `BroadcastChannel`, tries
   `window.close()` after 1.5 s, and keeps plain text and two links when the browser refuses.
6. **Admin tab `oauth-apps`** (`/admin/plugins?tab=oauth-apps`): client id, write-only secret (password box, blank on edit keeps
   the stored one, never read back), extra authorize parameters, the callback address to copy, setup state per platform and
   "check and publish ready platforms" (one bounded run, run again while `remaining > 0`).
7. Copy: `pluginConnect.*` in `plugin-connect-translations.ts` (13 locales) and the three `chat.platform*` settings in
   `registry-setting-text/chat-platform-connect.ts`.
8. **`platformCards: true` on every send (review K, M3).** `chatRepository` adds it (`withPlatformCards`) to normal chat, Compare,
   Consensus, Escalation, Decompose, Best-of-N, Pipeline, Cost ensemble and Role pack, the nine surfaces that may pause for a card. A client
   that cannot draw the cards (the coding agent, a tab loaded before the deploy) never sends it, and the server answers at once with
   the notice. A new send path goes through the repository, never around it.
9. **A lab shows its cards for the whole background run (review K, H6).** The shell mounts `PluginPromptsHost` while its `isPending`
   is true, so every lab passes `isPending || (isPolling && !ready)`, never the send's flag alone (Consensus did; `useConsensusPage`
   now returns `isRunning`).
10. **The "give up waiting" clocks do not run while a card is open (review K, M1).** Each lab poll hook counts polls through
    `useLabPollBudget(max, intervalMs)`; a poll made while `hasOpenPluginPrompt` (connect or approval card, read from the cards' own query
    caches, never past its `expiresAt`) is not counted, for at most twice the server's card wait in all. That wait is
    `connections.pollMaxMs`, read from the cached `connectTiming` query (`readCardPauseMs`, 0 until the server has answered, so nothing
    extra is skipped on a guess); no constant of its own (rule 76). Normal chat's response deadline (`RESPONSE_WAIT_TIMEOUT_MS`) is pushed
    back by the same wait, up to twice, while a card is open. A new poll hook uses the same budget hook.
11. **The marketing page is gated off** (`PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED`, default false): see
    `docs/05-frontend/seo-content-architecture.md`.

## A blocked Thread draft offers two fixes (2026-11-29, ADR-236)

`ThreadSafetyBlockNotice` (`useThreadSafetyResolution`) shows "Hide these details and approve" when `canRedact`,
and a confirmation checkbox with "Keep them as written and approve" when `canConsent`; the server decides both.
Only a consent sends `acknowledged: true` (`createThreadSafetyRequest`). Copy: `chat.threadFixSafety*` and
`chat.threadProgress.startError.safety*` (13 locales).

## A Thread edit review survives a reload (2026-11-29)

`useThreadPublicationDetail` follows `activeRevisionId || generation-state.pendingRevisionId`; the id was only in
React state, so a reload or a sleeping phone tab lost the running review. `threadStatePollMs` keeps reading the owner
state while `pendingRevisionId` is set (that read also records the verdict). A new settled generation status goes in
`THREAD_STATE_SETTLED_STATUSES`.

## Threads generation failure codes

`thread-generation-progress.constants.ts` maps each step failure code to a translation key. The context-window
codes `MODEL_CATALOG_UNREACHABLE`, `MODEL_CATALOG_REJECTED`, `CONTEXT_WINDOW_EXCEEDED` and `CONTEXT_WINDOW_ASSUMED`
have their text and hint in all 13 locales; the old `MODEL_CONTEXT_UNAVAILABLE` stays mapped so steps stored
before ADR-173 still read. A code without a key renders the raw key, so add the key chain to `i18n.types.ts`.

The idle-timeout codes `MODEL_IDLE_TIMEOUT`, `MODEL_HARD_CEILING`, `MODEL_REASONED_NO_ANSWER` and
`GENERATION_ATTEMPT_TIMEOUT` are mapped the same way. The ADR-174 start refusals
(`THREAD_GENERATION_NOT_PERMITTED`, `THREAD_GENERATION_NOT_IN_PLAN`, `MODEL_NOT_ALLOWED_FOR_PLAN`,
`THREAD_MODEL_UNKNOWN`, `THREAD_SPEND_CAP_TOO_LOW`) map through `THREAD_START_ERROR_KEYS` to
`chat.threadProgress.startError.*`; `resolveThreadErrorMessage` checks the code before the status. The running panel shows
`chat.threadProgress.stillWorking`. A test reads the threads-service enum, so a new refusal code fails the build until
it has a key in all 13 locales. A job with no money spent that made successful calls shows `chat.threadProgress.includedInPlan` (plus `includedInPlanTokens` when steps carry token counts) via `describeIncludedUsage`, never $0.00. `useHardwareSnapshot` sets `retryOnMount: false` and `refetchOnWindowFocus: false`, so an absent llamacpp-service (production) is called once per page load, never on every navigation. Full note: [`docs/05-frontend/threads-progress-codes.md`](../../docs/05-frontend/threads-progress-codes.md).

## Threads UI: label keys, buttons, publish banner

Never pass a template literal to `t()`. `t()` returns the key itself when it does not resolve, so a dropped `chat.` prefix
shows raw text (`threadPublicReportSPAM`) and no mocked test notices. Enum-dependent labels go through literal maps
(`THREAD_REPORT_REASON_LABEL_KEYS`, `THREAD_CHANGE_REQUEST_STATUS_LABEL_KEYS`); `threads-translation-keys.test.ts` reads every
quoted `chat.`/`common.` literal under the Threads files, fails on a template key, and checks the maps in 13 locales.
Label-bearing component tests use the real dictionary, not a key-echo mock.

After Publish the owner sees `ThreadLiveBanner` (address, copy, Open live Thread in a new tab, never an automatic redirect).
Threads buttons use the shared `Button`/`Checkbox`/`Select`/`Textarea`/`Badge` with lucide icons; share networks without a lucide
icon use the inline marks in `thread-share-icons.tsx`. Light-theme text on a card uses a dark shade plus `dark:` token
(`THREAD_STEP_OUTCOME_TONES`), because the bright status tokens measure 2.1 to 3.6:1 on white. A `QUEUED` job reads
"Waiting in the queue", never a stage name, and "Spent so far" is hidden until the amount is above zero (it shows the larger of `spentMicroCredits` and the newer `freeAllowanceMicroUsd`, so Free jobs show real spend). A platform-caused failure whose progress carries `allowanceRefunded: true` (read defensively by `readAllowanceRefunded`; the shared type does not declare it yet) adds `chat.threadProgress.platformFailureNotice` ("our side, your Free allowance was not used") to the failure card and relabels Retry as `retryOnUs`. The public reactions
endpoint cannot say who is asking, so a remembered reaction (localStorage, per user and Thread) fills its `null` until the
backend returns `viewerReaction`. Full note: [`docs/05-frontend/threads-buttons-and-publish-banner.md`](../../docs/05-frontend/threads-buttons-and-publish-banner.md).

## Threads Board: `/board` and `/board/[slug]` (2026-10-14)

Portal routes, behind login, noindex, not linked from marketing; SEO stays on `/threads/[slug]` (ADR-178). The URL is the only state: `?q=&sort=&lang=&type=&page=`. Hooks in `src/hooks/threads/board/`: `useBoardQueryState`, `useBoardList`, `useBoardSuggest` (200 ms debounce, enabled from 2 characters, keeps previous data), `useComboboxKeyboard`. Components in `src/components/threads/board/` (BoardPageView, BoardToolbar, BoardFilters, BoardFiltersSheet, BoardGrid, BoardCard, BoardSkeleton, BoardEmpty, BoardError, BoardPagination, BoardSearchCombobox, BoardSuggestionRow, BoardDidYouMean, HighlightedText). Query keys start with `thread-board`. Strings are `chat.threadBoard*` keys in 13 locales from `src/lib/i18n/locales/thread-board-translations.ts`. Cards show the publisher (initials circle, name, @username) when the API sends `owner`; see "Threaded comments" below. Highlights render as React text nodes from server offsets, never HTML. Every URL change is a `router.push` (Back works); `BoardPageView` remembers its URL for the reader's Back. Placeholders are `{name}` (card `{minutes}`, sources `{count}`, empty `{query}`). A list 429 shows a wait state; suggestions follow the `lang` filter; page max 500, query max 100 (input `maxLength` and the suggest request are both clamped). Reader article sets `lang`/`dir` from the Thread's content locale. The toolbar uses container queries (`@4xl`), not viewport breakpoints, because the sidebar takes 256 px. Card titles are `h2` under the page `h1`; the results count hides when the requested page is empty. Guest mode (`/threads/board`, public, read-only): the same components run under `BoardModeContext` = `Guest` (guest repository with a field whitelist, language default `all`, cards open `/<locale>/threads/<slug>`, server-rendered first page with `revalidate: 60`, sign-in banner and prompts, nav/footer/home links); see the "Guest mode in the frontend" section of the note. Note: [`docs/05-frontend/threads-board.md`](../../docs/05-frontend/threads-board.md).

## Threads owner UI, round 2 (2026-10-14)

- Publish shows for `READY_FOR_REVIEW` and `UNPUBLISHED` (or the service's `canPublish` / `canRepublish` when sent): `utilities/thread-publish-eligibility.utility.ts`.
- The public Thread article carries `lang` and `dir` from the Thread's content locale, not the page locale.
- Failure code and HTTP status, publication type, role and model ids sit in a collapsed Details disclosure with translated labels. New code keys: `PAYG_CAP_TOO_LOW`, `PAYG_PRICE_UNAVAILABLE`, `CLOUD_PROVIDER_UNAVAILABLE`, `FALLBACK_SKIPPED_SAME_PROVIDER`, `THREAD_FALLBACK_SAME_PROVIDER`, `THREAD_PUBLICATION_NOT_PUBLISHED`. The contract test fails when a service adds a code without a key.

### Public comment form validation

The "Post comment" form (`thread-public-community.tsx`, used by the Board reader and the public Thread page) is `noValidate`.
`useThreadCommentValidation` blocks an empty or whitespace-only comment: it sends no request, shows `chat.threadPublicCommentRequired`
in a `role="alert"` paragraph (`aria-invalid` + `aria-describedby` on the textarea) and returns focus to the textarea. Typing clears the message.

### Thread reader hides unresolved source markers

Sitemaps: `/sitemaps/<locale>/threads-N.xml` lists Threads of that content language; `all-threads-N.xml` lists every public Thread of any language under the app locale (`getPublicThreadSitemapPage(null, page)` = `scope=all`). The index adds the family for every locale when any Thread exists. The Thread page canonicalises to the content-language URL, so the app-locale URLs are discovery aids (ADR-182).

`ThreadReaderBody` runs the body through `stripUnresolvedSourceMarkers` (`utilities/thread-source-marker.utility.ts`) before rendering: internal `[hex16]` markers (single, doubled, comma and nested lists) are removed because the reader only has numbered sources and they never resolve. `[1]`-style numbers and other bracketed text are kept. It is a linear scan that mirrors the threads-service `stripCitationMarkers`; keep both in step.

## Threads wizard: recommended team (2026-10-14)

`useThreadGenerationForm` preselects the server team from `useThreadRecommendedTeam` (`GET /thread-publications/recommended-team`, 60 s stale time) and waits for it before choosing, so the default does not flicker; without it the wizard ranks only models the service called usable. The five pickers live in `ThreadTeamSection` under an Advanced `<details>`. `useThreadModelPicker` labels a model the account cannot use with its reason (`chat.threadTeam.reason*`, 13 locales) and ignores a click on it. Backups per role come from `withSeatFallbacks` (other providers only). Reason keys live in `thread-recommended-team.constants.ts` as a plain map, never a built string.

## The `@` plugin picker and the shared "+" menu on every composer (plugins batch 4, 2026-10-14)

- **`@` opens a combobox.** `RichPromptTextarea` takes an opt-in `pluginMentions` (the composer's
  `usePluginMentionSelection`). With it, typing `@` at the start of the text or after whitespace (never in
  a word or an email) lists the user's installed, enabled plugins (`GET /plugins/mentions`: installed plugins plus the user's own MCP servers, ADR-184;
  fetched on the first `@`, cached a minute, no polling). It is a WAI-ARIA combobox on the textarea
  (`aria-expanded`, `aria-controls`, `aria-activedescendant`, a polite count line) and takes ArrowUp/Down,
  Enter, Tab and Escape ONLY while open; closed or no match, every key keeps its meaning (Enter sends). It
  never opens or swallows keys during IME composition. Picking inserts `@Name ` and a chip; a chip whose
  `@Name` is edited out of the text is dropped (matched by label, not offsets); chips are sent as
  `pluginRefs`, max 5. The listbox is pinned above the textarea (logical CSS, 44px rows on touch); the
  design's bottom sheet positioned from `visualViewport` is NOT built.
- **Who owns what.** The composer hook owns the chips and spreads `selection.payload` into its request;
  `useOrchestrationComposer(false, {value, onValueChange})` does it for the labs (`sharedPayload` carries
  `pluginRefs`; Repair and Verify do not opt in, plugin tools have nothing to do there); Compare and
  in-thread Compare do it in their own hooks.
- **The timeline.** `PluginCallTimeline` (above an answer) draws `metadata.pluginCalls` and
  `metadata.pluginNotices`; `MessagePluginRefs` draws the chips a user message was sent with. What a plugin
  returned is plain text behind a disclosure, never HTML.
- **One "+" menu everywhere (rules/59).** Compare, in-thread Compare and the seven labs render
  `ComposerPlusMenu` (Attach / Context / Tools) plus the research chip, not loose buttons.
  `chat-surface-layout-contract.test.ts` fails if a loose `FileAttachmentPicker`, `PromptLibraryButton`,
  `ResearchToggle`, `ComposerContextControls` or `OrchestrationContextButton` comes back. With no thread yet
  the menu takes `draftContextPacks` and shows the pack picker (the choice rides with the run); the
  what-is-sent / memory / preview rows need a thread and are absent there (TD-045).
- **i18n.** `pluginChat.*` (13 locales, `plugin-chat-translations.ts`); status and notice keys are typed maps
  in `constants/plugin-call.constants.ts`, never template keys.

## Threaded comments and names (2026-10-14)

The public Thread page (`/threads/[slug]`, guests and members) and the in-app reader (`/board/[slug]`) share `ThreadPublicCommunity`. Components live in `src/components/threads/community/`: `ThreadAuthorBadge` (initials circle, name, @username; a null author reads `chat.threadCommunityMember`), `ThreadCommentBody` (text nodes with styled `@mentions`, never HTML or links), `ThreadCommentReactions`, `ThreadCommentComposer`, `ThreadCommentItem`, `ThreadCommentThread`. The publisher byline uses `publication.owner` (`ThreadAuthor`, optional) on the article and `item.owner` on Board cards.

- Data: `useThreadCommentsFeed(slug)` is an infinite query over `GET .../comments?page&pageSize` (top-level, newest first; each root carries up to 3 embedded replies, `nextReplyCursor`, `removed`). Replies load with `GET .../comments/:rootId/replies?cursor` through `useThreadCommentThread`, merged into the same cached page (single source of truth). Key factory: `queryKeys.threadPublications.{publicPage,comments,reactions}(slug)` in `repositories/shared/query-keys.ts`; every writer uses it (the old raw arrays are gone).
- Replies are flat under their root: one list, one visual level, a `Replying to @name` chip, unlimited chain (`utilities/thread-comment-tree.utility.ts`: `mergeReplies`, `insertComment`, `updateComment`, `applyReaction`).
- Reactions are optimistic with rollback (`useThreadCommentReactions`: cancel, snapshot, patch, restore on error, take the server counts on success). Guests see counts; the buttons are sign-in links.
- A new reply is inserted into the cache and the key is marked stale with `refetchType: 'none'`, because a refetch would fold the replies a reader already opened.
- `#comment-<id>` (the notification link) scrolls to and highlights the comment (`useThreadCommentHashFocus`; smooth scroll skipped under reduced motion). It only finds comments already loaded.
- Mentions: `tokenizeMentions` is one linear scan (name = letters, digits, `_`, inner `.`/`-`, at most 40 characters; an `@` inside a word is not a mention).
- Notifications: six kinds (`THREAD_COMMENTED`, `THREAD_COMMENT_REPLIED`, `THREAD_MENTIONED`, `THREAD_REACTED`, `THREAD_COMMENT_REACTED`, `THREAD_CHANGE_REQUESTED`) have icons (`NOTIFICATION_KIND_ICONS`) and text from `notifications-translations.ts`; `buildNotificationRowText` passes `actorName`, `actorUsername`, `title`, `excerpt` (missing ones become empty strings, never a raw placeholder).
- Strings: `chat.threadCommunity*` from `lib/i18n/locales/thread-community-translations.ts` (13 locales).

## Failure recovery panel (ADR-181, 2026-10-14)

`ThreadGenerationRecoveryPanel` (shown under the failure card when the service sent `failure.failureClass`) names the failed phase, a one-sentence reason (`chat.threadProgress.recovery.reason.*`), what the service already tried (`progress.healing`) and at most three remedies. Remedies come from the service; `useThreadRecoveryActions` runs them: Try again, Try again with <model>, Use the recommended team (reads the team on demand) and Shorter article send one retry; Choose another model, Raise the spend cap and Change the topic open the existing retry form; Add credit links to billing. `ThreadGenerationHealingNotice` says "Retrying with a different model..." while the service heals. New step codes (`HEAL_*`, `PROVIDER_REQUEST_TOO_LARGE`, `PROVIDER_CREDIT_EXHAUSTED`, `PAYG_PRICING_UNAVAILABLE`, `CLOUD_PROVIDER_REQUEST_FAILED`, `CLOUD_PROVIDER_EMPTY_RESPONSE`) have `code.*` and `hint.*` keys in all 13 locales; the contract test now also scans the healing constants and the shared strategy enum. The `startError.fallbackSameProvider` key is unused (the code was retired).

## Threads production bug batch (ADR-183, 2026-10-14)

- **Topic minimum** is `isThreadTopicLongEnough` (`utilities/thread-topic-length.utility.ts`): grapheme-counted letters and numbers, CJK counts 2.5 (4 pass, 10 otherwise). Same vectors as the threads-service copy. The topic boxes no longer use `minLength` (it counts UTF-16 units); `ThreadTopicHint` shows `chat.threadFixTopicTooShort` and Start/Retry stay disabled.
- **Sensitive-details block.** `generation-state.safetyBlock` renders `ThreadSafetyBlockNotice` (kind label from `THREAD_SAFETY_KIND_KEYS`, masked excerpt in a `dir="auto"` quote). The existing Edit draft button works on a blocked draft; the edit result invalidates `generation-state`, so the notice follows the newest text.
- **Degraded models** (`ThreadModelAvailability.Degraded`) are selectable by hand (`isSelectableAvailability`), labelled "failing often right now", and excluded from `usableModels` so they are never ranked in.
- **Source markers.** `stripUnresolvedSourceMarkers` also removes ids in Arabic-Indic or other digits, full-width and CJK brackets, and unwraps `[https://...]`. The server already numbers or drops them (`resolveCitationMarkers`); this is the defensive layer.
- **Queue line.** `describeThreadQueue(progress.queue)` adds "next in line" or "N jobs ahead" under the queued hint; a back-off or an older service shows only the existing hint.
- **Slug validator** allows 96 code points (the service issues up to 69).
- Strings: `chat.threadFix*` from `lib/i18n/locales/thread-fixes-translations.ts` (13 locales).

## Plugin catalog curation (ADR-187, 2026-10-15)

- `/admin/plugins/curation` (`PLUGINS_ADMIN` through the `/admin/plugins` prefix; linked from the Plugins admin header) has four tabs: curated entries, approval queue, rules, audit log. Components `components/admin/plugins/curation/*`, hooks `use-admin-curation-*` and `use-curated-entry-form`, repository `plugin-admin-curation.repository.ts`, utility `plugin-admin-curation.utility.ts`, strings `plugins-admin-catalog-translations.ts` (all 13 locales; the `pluginsAdminCatalog` namespace).
- The entry form never sends the probe key anywhere but the preview and publish calls and mounts only while the dialog is open. Publish is disabled until Preview tools has run; the server re-checks.
- Two notification kinds, `MCP_SERVER_APPROVED` and `MCP_SERVER_REJECTED`, have text in `notifications-translations.ts` (the rejection reason is `{excerpt}`) and an icon in `NOTIFICATION_KIND_ICONS`.

## Thread timestamps: `<RelativeTime>` (2026-10-15)

Every Thread date (public/marketing/in-app byline, Board cards, suggestion rows, comments and replies) renders `components/shared/relative-time.tsx`. The API stores and returns UTC ISO-8601 (`Z`); the browser localises it.

- **Utility** `utilities/relative-time.utility.ts` (`formatRelativeTime`, `formatFullDateTime`, `resolveRelativeBucket`, ...): buckets are just now (under 1 min or a future time), minutes, hours, days (yesterday via `numeric: 'auto'`), weeks, months, years, all from `Intl.RelativeTimeFormat` in the app locale. Only "just now" is a translation (`threadTime.justNow`, `thread-time-translations.ts`, 13 locales). A zoneless ISO string is read as UTC; an invalid value renders nothing.
- **Hook** `hooks/shared/use-relative-time.ts`: `useSyncExternalStore`, so server render and hydration show stable UTC text (`2026-10-14`, title `2026-10-14 10:00 UTC`) and the client then switches to the relative label and the visitor-zone `title` with no mismatch.
- **Ticker** `utilities/relative-time-ticker.utility.ts`: ONE 30 s interval for the whole page, started by the first subscriber, stopped by the last, silent while `document.hidden`. Each timestamp throttles itself (30 s under an hour, 1 min under a day, 10 min after). Never add a per-comment timer.
- Hover shows the full local date (`title`); touch devices have no hover tooltip, so the `datetime` attribute is the only full-date carrier there. Notification rows keep their own `formatNotificationTime`.

## Community QA fixes (2026-10-14)

- **Linked comment (`#comment-<id>`)**: `useThreadCommentsFeed` reads the fragment through `useThreadCommentHashId` (listens to `hashchange` and `popstate`), `useThreadCommentHashLoader` calls `services/threads/thread-comment-locator.service.ts` once per link: `GET .../comments/by-id/:commentId` (threads-service) gives the root, then top-level pages and reply-cursor pages are loaded, each loop bounded by `THREAD_COMMENT_LOCATE_MAX_PAGES`. A 404 shows `chat.threadCommunityCommentGone`. A notification for the Thread already open sets `location.hash` (`samePageHash`) because `router.push` of a hash-only change fires no `hashchange`.
- **Public pages never redirect on a dead session**: `lib/http-client.ts` clears the stored session on 401 plus failed refresh, and redirects to `/login` only when `isPublicPath(window.location.pathname)` is false. Do not add a second redirect for public Thread/Board reads.
- **Marketing header**: `MARKETING_WIDE_NAV_LOCALES` (de, ru, fr, es, pt, it) keep the hamburger until `2xl`; other locales switch at `xl`. A new long locale goes in that list. Measured overflow before: de/ru/fr up to 1502px at 1440px.
- Mentions render as chips only for usernames in the comment's `mentions[]`; "Comments (N)" uses the page `commentTotal` (all visible comments and replies); Ctrl/Cmd+Enter submits both composers (`submitOnShortcut`); the forced password change keeps the locale (`withLocaleOf`).

## Plugins QA fixes (2026-10-15)

- **FormData needs its own content type.** `httpClient` defaults to `application/json`, and axios turns a FormData into JSON when it sees that header (the import upload arrived as `{"file":{}}`). `apiClient.post` sends `MULTIPART_FORM_HEADERS` for a FormData body so the browser adds the boundary. Regression: `services/shared/__tests__/api-client-multipart.test.ts` runs real axios with a stub adapter.
- **Plural counts** go through `usePluralText()` / `pluralText` (`Intl.PluralRules`) and the `pluginQa.count.*` keys; every locale carries all six forms (`plugin-qa-fixes-translations.ts` fills the forms a language does not distinguish) so the dictionaries stay key-identical. Never `t('...', { count })` for a noun.
- **Optional runtimes (Ollama, llama.cpp) are asked through `throughOptionalProvider`.** 404/502/503 stops requests for the session, other failures back off 2 s doubling to 5 min, window focus (at most every 30 s) and opening the provider's own page re-check. The chat page used to send ~70 failing requests a minute.
- **Rate-limited import** shows "Try again at HH:MM" from `Retry-After` (`pluginImportRetryTime`); admin audit actions, targets and categories are translated (`ADMIN_CURATION_AUDIT_*_KEYS`, `pluginQa.audit.*`).

## Reader change requests and locale-aware auth links (ADR-188, 2026-10-15)

- **Owner review.** `ThreadChangeRequests` (list) renders `ThreadChangeRequestCard` per request: requester `Name (@username)`, `<RelativeTime>`, text, status badge, `id="change-request-<id>"`. `useThreadChangeRequestHighlight` scrolls to and rings the request named by `#change-request-<id>` (the notification link). Accept opens `ThreadChangeRequestChoice`: **Apply with AI review** (the old revision form, `mode: AiReview`) or **I will edit it myself** (`mode: EditMyself`: resolves with no `revision`, then `onEditMyself` = `detail.startEditing`). Decline sends an optional reason. The section also shows for a Thread with pending requests that is not published.
- **Where it is reached from.** `ThreadOwnerChangeBar` on the owner's own public Thread (data: `useThreadViewerOwnership`, only for signed-in readers, `{ isOwner:false }` for everyone else), the `threadCrBadge` on the Threads list (`pendingChangeRequests`), and the notification link. "My suggestions" is `/threads/my/suggestions` (two segments, so it can never be mistaken for a public `/threads/<slug>`).
- **Public credit line.** `ThreadChangeCredits` shows `@username`s from `GET .../change-requests/credits` (accepted or applied only). A refused suggestion shows `threadCrErrorOwn` (403) or `threadCrErrorLimit` (429) through `suggestionErrorKey`.
- **Strings** are in `thread-change-requests-translations.ts` (flat `chat.threadCr*`, 13 locales) and the three new kinds in `notifications-translations.ts`. Do not add a value that is identical in every locale: the completeness tests reject it.
- **Auth links carry the language.** A bare `/login` is answered with a redirect to `/en/login`, so a reader in /ar, /ja or /de landed on English. Use `useLocalizedHref()` (components/hooks), `localizeHref(path, locale)` (plain code) or, for the pair sign-in/sign-up, `useAuthSwitchHref` (also keeps `returnTo`). The guest Board/Thread banner uses `guestSignInHref(target, pathname)`; `returnTo` stays language-less and `use-login` puts the sign-in screen's language back on it. `public-auth-links-locale.test.tsx` fails if any file under components/{threads,marketing,auth} or hooks/{threads,auth,marketing} names `ROUTES.LOGIN`/`REGISTER`/`'/login'` without a helper (en, ar, fa, ja, de are rendered).

## Thread article rendering and "Improve formatting with AI" (ADR-189, 2026-10-16)

- **One renderer.** `ThreadReaderBody` (public Thread page and Board reader) and the owner preview draw `ThreadArticleBody` (`components/threads/article/`): table of contents (only for 3 or more H2/H3; a `<details>` block on a phone, a sticky column from `lg`), reading time, and `ThreadArticleMarkdown` = `react-markdown` + `remark-gfm` + `rehypeThreadHeadings` with `skipHtml` (no `rehype-raw`, no images, scheme-checked links with `nofollow ugc`). Do not point it at `PublicMarkdownRenderer` again (that one makes every heading an h4) and do not add `rehype-raw`.
- **One h1.** The page owns it. `rehypeThreadHeadings` removes a first `# Title` equal to the page title and turns any other H1 into an h2; H2/H3 get ids from `slugifyHeading` (the heading's own script, duplicates `-2`). `extractThreadToc` applies the same rules to the source text; `thread-article-markdown.test.tsx` compares both for every battery, so change them together.
- **Callouts.** A blockquote whose first element is a bold label (`> **Note:** ...`) is a Note/Tip/Warning box (`calloutKindOf`, labels in all 13 languages in `THREAD_CALLOUT_WORDS`); an unknown label with a colon is a Note. Icon plus `sr-only` name; colours are 950-on-50 shade pairs with a `dark:` variant (the one place the no-`dark:` rule yields: they are semantic status colours, like `THREAD_STEP_OUTCOME_TONES`).
- **Tables** scroll in their own box (`data-thread-table`, `max-h-[32rem]`, sticky header, striped rows, `text-start`); print CSS lives at the end of `globals.css` (`.thread-article`); smooth anchor scroll only under `prefers-reduced-motion: no-preference`.
- **Format panel.** `ThreadFormatPanel` (one render line in `thread-publication-detail.tsx`) -> `useThreadFormatPanel` -> `threadFormatRepository.preview`. Each click gets a new idempotency key; "Use improved version" calls the existing `editRevision` (cap `THREAD_FORMAT_ACCEPT_CAP_USD`) and hands the new revision to `startRevisionFromChangeRequest`, so the normal review path runs. Strings: `threadArticle.*` (`thread-article-translations.ts`, 13 locales).
- Not built: a last-updated line (the public API has no `updatedAt`), translations for the `FORMAT_*` step codes. Decision: [ADR-189](../../docs/13-adr/adr-189-thread-articles-are-typeset-by-a-guarded-format-stage-and-rendered-as-rich-safe-html.md).

## Lighthouse 1.0 hygiene (2026-10-27)

- The shared HTTP client (`lib/http-client.ts`) must never reach `content-registry.*` or `public-page-seo*`
  through its imports (guarded by `lib/__tests__/http-client-weight.test.ts`): a 4 MB registry chunk on every
  page fails `valid-source-maps`. Use `isPublicThreadsPage` (utilities/redirect-to-login.utility.ts), not `isPublicPath`.
- Zod runs jitless in the browser (`src/instrumentation-client.ts` → `lib/validation/zod-runtime.ts`) because the
  CSP has no `unsafe-eval`. Do not import zod-runtime from server-only code.
- Form controls need `id`/`name` (Radix `Select` takes `name`); a language switcher's `aria-label` must contain
  the visible text (`AR` on a phone). See docs/09-testing/lighthouse-ci.md.

## Failed review wording and "Research more" (ADR-193, 2026-10-27)

- A review the Judge or Critic blocked while the score met the minimum is never called "too low": `ThreadGenerationFailureCard` shows "Blocked by an unmet requirement", the reviewer's blocker texts exactly as given in `ThreadReviewVerdictView` (`<blockquote dir="auto">`, never translated) and the score line "84 of 100, needs 80 and no blockers" from `failure.review`. A step with `JUDGE_BLOCKED` / `CRITIC_BLOCKED` / `*_SCORE_LOW` renders the same view from its excerpt (`parseThreadReviewVerdict`).
- The extra research pass has step codes `EVIDENCE_GAP_RESEARCH*` ("Looking for the missing sources", "Found {count} new sources"), mapped in `constants/thread-evidence.constants.ts` and resolved before the generic code table in `resolveThreadFailureKeys`.
- `RESEARCH_MORE` is a one-click retry with `refreshResearch: true`; `NARROW_CLAIMS` opens the retry dialog on the topic (`openNarrow`) with a hint. The dialog has a "Research more before writing" checkbox, ticked by default after an `EVIDENCE_GAP` failure, sent as `refreshResearch` only when ticked.
- Strings: flat `chat.threadEvidence*` keys from `lib/i18n/locales/thread-evidence-translations.ts` (13 locales; keep `{reviewer}`, `{score}`, `{min}`, `{count}`).

## Accept these gaps (ADR-194, 2026-10-27)

- The server offers the remedy `ACCEPT_GAPS` when `failure.review.evidenceGapBlockers` is not empty. It is third of the three buttons; it is never one-click: `useThreadRecoveryActions` calls `retryForm.openAcceptGaps()`, which opens the retry dialog with `showGapPicker`.
- The dialog lists `gapChoices` (`threadGapChoices`, the reviewer's own words, `dir="auto"`, never translated) as unchecked checkboxes in a `<fieldset>`; the submit button stays disabled until one is ticked. Only a ticked text that the review listed is sent, as `acceptedEvidenceGaps` (`normalizeAcceptedGaps`: at most 8, 300 characters). The ordinary retry form never sends it.
- `ThreadGapsNotice` is shown above the article (outside the article's own direction) in `ThreadPublicArticle` and `BoardReaderView` when `publication.gapsDisclosed === true`. Never hide it and never add the flag to JSON-LD.
- Steps `ACCEPTED_GAPS` / `ACCEPTED_GAP_WAIVED` list their texts (`THREAD_GAP_LIST_CODES`); `LIMITATIONS_MISSING` is a plain message.
- Strings: flat `chat.threadGaps*` keys from `lib/i18n/locales/thread-accepted-gaps-translations.ts` (13 locales, no placeholders). Decision: [ADR-194](../../docs/13-adr/adr-194-the-owner-can-accept-disclosed-evidence-gaps-and-the-article-says-so.md).

## Fonts are self-hosted (2026-10-27)

`src/app/fonts.ts` declares Inter, Archivo and IBM Plex Mono with `next/font/local` from the woff2 files in
`src/app/fonts/` (latin subset, OFL licences beside them). Never import `next/font/google`: its build-time download
failed the CI frontend build at random (`Cannot read properties of null (reading '1')`, Google answered with a
font URL the loader could not parse). Guarded by `src/app/__tests__/self-hosted-fonts.test.ts`. To add a weight,
copy the file from the matching `@fontsource/<family>` package and add it to `fonts.ts`.

`PLAN_CALL_LIMIT_EXCEEDED` (ADR-197, 2026-10-30) is a 402 refusal: one request is larger than the plan allows for a single message. It is mapped in `chat-stream-error.constants.ts`, `message-speech.constants.ts`, `api-error-code.enum.ts` and `billing-error.utility.ts`, and `billing.errors.PLAN_CALL_LIMIT_EXCEEDED` has a translation in all 13 locales. The text names no price or cap.

Admin plan model-access page (`use-model-access-page.ts`): in `ALLOW_COST_CLASSES` mode a model without a row is already allowed, so save sends only the rows that differ from the default (blocked, a role switched off, or a daily override). Sending one row per catalogue model passed the auth-service 100 KB JSON limit and failed with "request entity too large" (2026-10-30). Saved overrides are merged over the catalogue defaults on load, so a save does not drop them.

Model pickers dim what the plan excludes (ADR-198). `useModelPlanAccess` asks `POST /chat-messages/model-access` (chunks of 300, cached a minute) and `useAvailableModels` sets `isLocked` on each cloud model; the shared `ModelPicker` (which the escalation builder and the AI-action dialog use) and the Compare list render it dimmed with the "Not on your plan" tag and refuse the click. The server decides: never re-derive a model's class in the browser. A failed lookup locks nothing. Local models are not asked about.

### Thread progress follows the newest update

`useThreadFollowBottom` (`hooks/threads/use-thread-follow-bottom.ts`) keeps the owner progress panel scrolled to the bottom
while a job runs, continuously (ADR-201). A `ResizeObserver` on the panel, its content and the scroller wakes a
`requestAnimationFrame` loop that eases `scrollTop` toward `scrollHeight - clientHeight` (`easedScrollStep`,
`utilities/scroll-follow.utility.ts`; frame-rate independent, one read and one write per frame, idle on arrival), so text
growing inside a step is followed too, not only a new step. `threadProgressSignature` still wakes it. The real scroller is
`<main>` (`findScrollContainer`). It stops when the reader scrolls up on purpose (wheel up, touch drag, PageUp, ArrowUp,
Home) and resumes once the scrolling element is within `THREAD_FOLLOW_BOTTOM_THRESHOLD_PX` (24) of its own bottom; the check
reads `event.target` (capture listener), never `window.innerHeight`. Reduced motion jumps instantly; a settled job never
scrolls.

The progress itself is pushed: `useThreadProgressStream` opens `GET .../generation-progress/stream` with `connectSse` (fetch
streaming with the Authorization header) and writes each snapshot into the `threadProgressQueryKey` cache entry, so no
component changed. While the stream is live the 3 s poll is off; while it connects, reconnects (4 attempts, jittered
back-off, `Last-Event-ID`) or has failed, the poll runs as before and the stream is retried up to 3 times, 30 s apart. A
403/404 is never retried; a tab hidden for 60 s closes its stream and reopens it (fresh snapshot) when shown; snapshots
older than the cache are dropped (`isStaleThreadProgress`); streamed snapshots never spend the 400-poll budget. No UI string
shows the stream state (no new i18n key). See [ADR-201](../../docs/13-adr/adr-201-thread-progress-is-pushed-over-sse-with-polling-fallback.md).

## Admin users: presence, ban, set password, registration origin (ADR-200, 2026-10-31)

- `usePresenceHeartbeat` (mounted in `PortalShell`) pings `POST /users/me/heartbeat` every 60 s while the tab
  is visible and signed in; failures are ignored on purpose.
- The users page gets ban / unban / set-password handlers as one `security` prop
  (`useAdminUserSecurityMutations`). A generated password lives only in the dialog's React state and is
  dropped on close; never log it or put it in a query cache.
- `resolveAdminUserCapability` now has `canBan` and `canSetPassword` (false on your own row and on the
  super administrator).
- A refresh answered `ACCOUNT_BANNED` stores a one-shot notice (`ban-notice.utility.ts`, sessionStorage) so
  the sign-in page can explain. The login page message comes from the error code, never the server text.

## Usage and presence by app (ADR-238, 2026-11-30)

- One table, `components/common/client-split-table.tsx`, answers "how much came from the coding agent": admin user
  usage dialog, explorer per-user view, the Observability shell (`ClientSplitCard`, every page with the shared
  filters; not Failures or Tracing, which read the audit log) and the user's own `/usage`. Do not add it to
  organization-owner pages.
- `/admin/users`: online-app badges, an "Online now on" filter, per-app online counts, per-app last seen.
- The web app signs in with `clientKind: 'WEB'`. The dashboard thread count adds `origin=CODING_AGENT`.
- Input and output token totals already include cached, cache-write and reasoning: never add them again.
- Strings: `lib/i18n/locales/client-surface-translations.ts` (13 locales).
- **`usePathname()` keeps the language prefix** (`/en/observability/tracing`). Run it through
  `stripLocaleFromPathname` before comparing it with `ROUTES`; mocked tests with bare paths hid this until a browser
  run (observability shell and tabs, 2026-11-30).

## Threads list page (ADR-206, 2026-10-31)

- `/threads` is a paged, searchable list: `useThreadList` composes URL state (`?q=&status=&page=`), `useThreadListQuery` (keepPreviousData, key under `['thread-publications','mine']`), debounced search, publish and delete.
- Strings are in `src/lib/i18n/locales/thread-list-translations.ts`, read with `useThreadListText` (not yet spread into the locale files). Failure reasons come from `resolveThreadFailureKeys`; never render provider text.
- Row states and actions follow the service flags `canPublish` / `canDelete`; types live in `types/thread-list.types.ts`. See `docs/05-frontend/threads-my-list.md`.

## Admin sessions (ADR-204, 2026-10-31)

- `/admin/users/[id]/sessions` (link in the user detail dialog) lists one user's logins with a state filter and
  paging; `/admin/security/sessions` (super administrator only, `superAdminOnly` sidebar item) holds the
  system-wide buttons. Both pages are composed from `components/admin/sessions/*`; hooks in
  `hooks/admin/use-user-sessions-*.ts` and `use-global-session-*.ts`; calls in
  `repositories/admin/user-sessions.repository.ts`; strings in `locales/admin-sessions-translations.ts`
  (typed by `types/admin-sessions-i18n.types.ts`, key set pinned by a test).
- The two-step guard keeps the one-time token **only in a ref** (not state, cache or storage), clears the
  password field as soon as the call returns, and drops the token on cancel, use or after 55 s. The typed
  phrases live in `SESSION_GLOBAL_PHRASES` and must equal the server's.
- Ending your own current login sends `confirmCurrent: true` and the dialog shows the warning first; the next
  request then follows the normal signed-out flow (refresh answers `SESSION_TERMINATED`).

## Media-output models in the picker (2026-10-31)

`getConnectorModelCapabilityBadges` badges image, video and audio generation models by id (`ImageOutput`, `VideoOutput`, `AudioOutput`). `typeModelsByMediaKind` (`utilities/model-picker-media-kind.utility.ts`) lists a provider's chat models first, then its Image, Video and Audio models, each tagged with `mediaUi.modelKind.*`. The built-in `IMAGE_CAPABILITIES` entry is only a fallback, shown when the connector's catalog lists no image model. Keys `mediaUi.capability.audioOutput` and `mediaUi.modelKind.{image,video,audio}` exist in all 13 locales.

### Audio-output models in the picker (2026-11-01)

`media-capabilities.utility.ts` badges audio-output models (TTS, Lyria) as Audio input and Audio output only: the
sync's capability guess could leave a Vision flag on them, and the picker ignores Vision and Video-input for any model
whose `mediaKind` is audio.

## Gemini video model (2026-11-01)

Gemini video is `gemini-omni-1.1-flash` (Interactions API, about $0.10/s, routing seed v16). Google shut Veo 3.1 down on 2026-10-22; image-service walks a refused Veo pick to Omni. `src/constants/video.constants.ts` mirrors the shared video-model pattern (it must recognise `gemini-omni-*`).

## Credit fallback card and the picker cost mark (2026-11-02)

- Settings card `components/settings/credit-fallback-mode-card.tsx` with `hooks/settings/use-credit-fallback-mode.ts`: Ask, Auto-free (the stored FALLBACK) or Stop, saved through `PATCH /users/me/preferences` (ADR-161 amendments). Keys `settings.creditFallbackMode*` (6) in 13 locales. The bubble banner `components/chat/credit-fallback-notice.tsx` (banner only, no popup) words the AUTO credit guard's `WOULD_SPEND_CREDIT` / `CREDIT_USED_NO_INCLUDED_MODEL` notices by `metadata.creditFallback.mode`, links Settings in Ask (`utilities/credit-fallback-notice.utility.ts`), keys `creditFallback.*` in `credit-fallback-translations.ts`. Enum/types/constants live in `enums/`, `types/`, `constants/credit-fallback-mode.*`, never in the TSX.
- `components/chat/model-cost-mark.tsx` draws a 4-pip cost band from `costClass` in the `/chat-messages/model-access` answer, and the picker dims a row whose `coveredByAllowance === false` (a hint; a locked model stays locked, ADR-198 amendment). Keys `chat.modelSelector.cost.*` (11) in 13 locales. The band is a band, never a price (rule 37). `parallel-model-row.tsx` (Compare) draws the same mark and the same dim; only `isLocked` blocks a tick.
- Gap: the Compare picker (`parallel-model-row.tsx`) shows no mark yet.
- Billing ledger label `billing.credit.surface.TRANSCRIPTION_READ` (13 locales, `credit.constants.ts`) for ADR-216.

## Thread translations (2026-11-02, ADR-217)

A public Thread page reads `?lang=` (an app language only; `readRequestedThreadLanguage`). The text language and the app language are separate: `ThreadLanguageSwitch` changes `?lang` and nothing else, so the interface, comments and reactions stay in the path locale. The in-app Board reader (`/board/<slug>`, `useBoardReader`) reads the same `?lang=` (`threadLanguageFromParam`) and shows the same switch above the article; the source text keeps the shared `publicPage` key so view counts still land. A translated copy canonicalises to `/<lang>/threads/<slug>?lang=<lang>`; the written language keeps its own canonical; `availableLocales` become hreflang alternates. The query key is per language (`queryKeys.threadPublications.publicArticle`). The sitemap family `translated-threads-N.xml` lists each language's copies. The home hero carries the Public Threads card (`home-threads-promo`) under the logo; strings live in `lib/i18n/locales/thread-translation-translations.ts` (13 locales). In the local dev container a source change may not reach `next dev` over the Docker mount: `docker restart claw-frontend` before browser-testing.

## Live Intelligence (2026-11-22, ADR-221)

- Routes: `/live` (`app/(portal)/live`), `/admin/live` (`app/(portal)/admin/live`, staff overview and policy) and the public
  marketing page `/features/live-intelligence` (13 locales, content in `constants/live-intelligence-marketing-content/`).
- **hls.js is imported only in `src/utilities/hls.utility.ts`, with a dynamic `import()`**, so the library is its own chunk
  fetched when the live player opens. Never import it anywhere else. HLS plays through the live-service same-origin proxy
  (`/api/v1/live/streams/:id/hls/*`), so the CSP stays closed.
- UI strings: `src/lib/i18n/locales/live-translations.ts` (the `live` dictionary key, 13 locales).
- Ledger label `billing.credit.surface.LIVE_INTELLIGENCE` (13 locales, `constants/credit.constants.ts`).
- Platforms (batch 2): YouTube, Twitch, Kick and Facebook play in one allowlisted iframe (`constants/live-embed.constants.ts`,
  `utilities/live-embed.utility.ts` adds Twitch `parent` and YouTube chat `embed_domain`). The other 11 platforms are
  `LINK_ONLY` ("Watch on <Platform>") unless server pull reads them (below); Discord is refused. CSP `frame-src` lists exactly those embed origins and nothing
  else; `www.youtube.com` is allowed in `frame-src` only (live chat).
- Live chat: a "Live chat" tab when `chatEmbedUrl` passes the allowlist; an "Open chat on <Platform>" link always sits
  under it (React cannot see a refused cross-origin frame).
- Browser capture (YouTube and the embeddable platforms): "Analyze with my browser" → consent dialog →
  `getDisplayMedia` tab audio → `public/worklets/live-capture-processor.js` → 6 s 16 kHz PCM16 WAV →
  `POST /live/sessions/:id/audio`. The capture code is loaded with a dynamic `import()` after consent (rule 47). The
  owner accepted the platforms' terms risk (2026-11-22). No mobile browser has `getDisplayMedia`: there the source is
  the **microphone** (`pickLiveCaptureSource()`, `LIVE_CAPTURE_MIC_CONSTRAINTS` with echo cancellation, noise
  suppression and auto gain OFF), same pipeline, "Analyze using microphone".
- `SERVER_PULL` (ADR-221 batch 3, widened 2026-11-23): any platform but Discord whose stream is live and readable by
  the server (yt-dlp; Instagram usually fails and falls back). The feed reveals by wall clock, no capture panel (a
  "ClawAI analyzes this stream on its servers" line, `data-testid="live-server-pull"`), heartbeats run as playing while
  the modal is open. YouTube/Twitch/Kick/Facebook show their official embeds; a platform with no embed comes back with
  `embedUrl: null` and `useLiveModal().isPlayerLinkOut` shows the "Watch on <Platform>" link-out beside the full feed.
  Admin `/admin/live` has ONE switch "Analyze live streams on ClawAI servers" (`LivePolicyFlag.SERVER_PULL`): on stores
  `LIVE_SERVER_PULL_PLATFORMS` (every `LivePlatform` but Discord), off stores `[]`; an absent list reads as on.
- Captions and theme (2026-11-24): `revealLiveCaptions` shows the exact words when the caption's language matches the
  viewer's, the translation otherwise, and hides a foreign caption until its translation arrives (12 s, then the
  original). Cards and highlights: the server sends the translated copy first; the feed store keeps it in
  `cardTranslations` (`eventId:version`) until the card arrives, so never drop a copy whose card is not there yet.
  `useLiveEmbed` themes the chat (`themeLiveChatUrl`: YouTube `dark_theme=1`, Twitch `darkpopout`) and the
  iframe carries `chatColorScheme`; never let the frame's `color-scheme` differ from the page (white on white).
  The modal is full screen on phones; the AI Analysis tab strip uses `LIVE_PANEL_TAB_CLASS` (icons over labels on
  touch, never wraps); `PopoverContent` has no padding of its own (add `p-3`).
- Locale and marketing-content files with Hindi or Thai text can format differently on Windows and on CI's Linux
  Prettier (2026-11-22 `format:check` failure). Run `npx prettier --write` on them right before committing.
- YouTube channel links play through the `live_stream` embed; `@handle` links show the `youtubeHandleError` string.
- The dev frontend (Turbopack in Docker on Windows) does not see new routes or edits to existing files until
  `docker restart claw-frontend`.

## Live & Videos (2026-11-24, ADR-221 batch 6)

- Renamed: nav `live.nav.live` = "Live & Videos", page title "Live & Video Intelligence" (13 locales). Never write
  "live only" copy again: the surface takes live streams AND recorded videos.
- A `RECORDED` resolution offers two buttons: "Watch with live analysis" (play along; `useLiveModal` treats it like
  server pull) and "Summarize video" (`useLiveSummaryStart` → `LiveSummaryDialog` estimate from
  `liveSummaryEstimate`; confirming with paid minutes also calls approve-credits). A summary session
  (`session.summary`) reveals everything at once (`LIVE_REVEAL_ALL_AT`) and shows times as offsets from
  `mediaStartAt` (`formatLiveClock(at, locale, origin)`); status wording comes from `liveStatusPresentation`
  ("Summarizing the video" / "Summary ready" / "Video ended"), the header badge from `liveModalBadgeKey`.
- Embeds added to `LIVE_EMBED_ALLOWED_ORIGINS` (and so CSP `frame-src`): Instagram, TikTok, Dailymotion, Vimeo player.
- Public pages: `/features/live-intelligence` (rewritten, same URL) and `/features/live-intelligence/platforms`;
  the platform list is ONE constant, `LIVE_MARKETING_PLATFORMS`, read by both public pages AND the in-app
  `LiveSupportedPlatforms` list on `/live` (owner 2026-11-26: "write down all the platforms we support"). Only
  platforms whose real link passed `POST /live/sources/resolve` (live ones also captioned) are listed, with
  `live`/`recorded` as tested; the copy says "more than 50 platforms". Add one only after
  `scripts/qa/live-platform-sweep.mjs` and `live-language-matrix.mjs` pass for it. Media:
  `public/marketing/videos/live-and-videos-{promo,demo}.mp4` (H.264; the owner's originals were HEVC, which Chrome
  plays only with hardware support) and `public/marketing/live-and-videos/*.png` (real 390x844 dark screenshots).
- Portrait (2026-11-25): `session.portrait` frames the player 9:16 via `LIVE_PLAYER_FRAME_CLASSES` (36dvh on a
  phone so the status line stays visible, 70dvh on desktop); the caption overlay is `line-clamp-3` and hidden on a
  summary; a recorded video shows no "Open chat on" link (`modal.isRecorded`).
- Round 2 (2026-11-26): a card in another script with no translation yet renders "Translating…"
  (`liveCardLanguageState` PENDING, `data-testid="live-card-translating"`), after 45 s the original with a
  "shown in its original language" line (ORIGINAL); foreign captions wait 30 s. A `LINK_ONLY` source with reason
  `SERVER_PULL_UNAVAILABLE` says the server cannot read it right now (never a mic or tab-audio offer). A `REPORT`
  card (the one-click summary's detailed report) renders through `LiveReportBody` (`parseLiveReportBody`: a heading
  per blank-line section, `0:44` times on the start side). `/admin/live` picks the main, vision and 1-3 agent models
  with the chat `ModelPicker` (`admin-live-model-chain.tsx`); only models Live can call are listed (rules/71).

- 2026-11-29: a `CONTEXT` card ("Context and research") renders like the report: `LIVE_SECTIONED_CARD_KINDS`
  (REPORT, CONTEXT) go through `LiveReportBody`. The server separates sections with one blank line, so a section
  never contains one. A new headed card kind is added to that set, its accent and its label map.

## Sign-up abuse defences (2026-11-27, ADR-222)

Doc: `docs/05-frontend/sign-up-abuse-defences.md`. Traps:

- Sign-up is eager (`useBotCheck(REGISTER, true)` solves the proof of work, renders Turnstile, loads reCAPTCHA on
  mount); sign-in is lazy (`useBotCheck(LOGIN, false)`): no check and no third-party script until a 428, then
  `authService.loginWithBotCheck` retries ONCE with checks and sends them up front afterwards. `device` is always
  sent by `authService.register` / `loginWithBotCheck` (`lib/bot-check/device-fingerprint.ts`).
- The PoW loop exists twice: `public/workers/pow-solver.js` (plain JS, not bundled) and `lib/bot-check/pow-solver.ts`
  (client + main-thread fallback). Change both; `pow-solver.test.ts` runs the real worker file.
- Every token is single use; a check that cannot run is left out, never fails the submit. Typing is never disabled
  while checking; only the button label and the `BotCheckNotice` status line change.
- Copy: `auth.botCheck.*` + `adminSecurity.*` in `locales/anti-abuse-translations.ts`. DISPOSABLE_EMAIL and
  EMAIL_DOMAIN_UNDELIVERABLE go on the email field; SIGNUP_TEMPORARILY_LIMITED is matched by code BEFORE the bare-429
  fallback (it is the platform pausing sign-ups, not "too many attempts").
- `/admin/security/sign-up`: secrets are write-only (empty box, empty box never sent);
  a secret saved on this page (row `configured`) shows "Remove saved secret" to an editor, which PUTs `''` at
  once (no dialog, `useRemoveSecuritySecret`) and reloads the same three queries as a save
  (`useInvalidateSecuritySettings`); the server's key, if any, then takes over (`secretKeySource` ENVIRONMENT/NONE).
  Route gated on `ADMIN_SYSTEM_VIEW`, saving on `ADMIN_CREDIT_MANAGE` (what `PUT /admin/settings/:key` enforces).
  Linked accounts open from the user detail dialog (`UserLinkedAccountsDialog`, keyed body).
- The settings rows alone mislead: production captcha keys live in the auth-service ENV and the ~10k built-in
  throwaway list is always on. `GET /admin/security/sign-up/status` (`useSignupProtectionStatus`) drives the On/Off
  badge, the key source (SETTING wins, else ENVIRONMENT, else NONE), the secret placeholder per source and the
  server's site key as an empty site-key box's placeholder; the page still works from the rows if it fails.
  `GET .../email-check?value=` (`useEmailDomainCheck`, query on Check, `retry: false`, 400 = invalid value) answers
  from SAVED settings, so a save invalidates `systemSettings`, `signupProtectionStatus` and `signupEmailChecks`.
  Placeholders are resolved in `utilities/signup-protection-status.utility.ts`, never in the input.
- CSP: Turnstile/reCAPTCHA hosts are in `script-src` and `frame-src` (`BOT_CHECK_CSP_*_SOURCES`), never in
  `connect-src`/`img-src`.

## Research rounds in the work log, and the platforms page (research engine B2/B3, 2026-11-28)

- **Counters are optional params.** chat-service adds `round`, `queries`, `languages` (ISO list),
  `duplicatesRemoved`, `reusedFromThread`, `platforms` (slugs) to BACK_TO_AI, REPLANNED, SEARCH_STARTED and
  SEARCH_DONE. `utilities/narration-counters.utility.ts` renders them; a line without them is the old string exactly
  (tested). Round 1 is not a follow-up. Zero and one-item counters are left out; a non-integer is ignored, never shown.
- **The locale comes from `LocaleContext`** (`useNarrationLog`, the one hook in `narration-log.tsx`), not from `t`:
  it picks plural forms (`narration.count.*`, filled to six forms like `pluginQa.count`) and names languages via
  `Intl.DisplayNames` (`utilities/language-name.utility.ts`), joined by `Intl.ListFormat` (`list-format.utility.ts`).
  A single language equal to the reader's own is not named. Platform slugs get brand names from
  `RESEARCH_PLATFORM_DISPLAY_NAMES` (unknown slug: title-cased).
- **`/research/platforms`** (nav `nav.researchPlatforms`, under Research next to Providers) is gated on
  `RESEARCH_PROVIDERS_MANAGE`, the permission research-service enforces. Controller `useResearchPlatformsPage`
  composes list / filter / form / delete / toggle / tests hooks; repository `research-platform.repository.ts`;
  validation `lib/validation/research-platform.schema.ts` (slug pattern, API kind for OFFICIAL_API, a domain for
  SITE_SEARCH). The slug is fixed after create (never in the PATCH). A save error shows translated text by status
  (409 slug taken, 400 invalid), never the server message. Several rows can test at once (pending per row).
  Test ids: `research-platform-row|toggle|test|test-result|edit|delete-<slug>`, `research-platforms-add|empty|error`.
  API kind names are product names in `RESEARCH_PLATFORM_API_KIND_LABELS`, not in the dictionaries (the ja/th/zh
  completeness tests reject values equal to English). Copy: `researchPlatforms.*` in
  `locales/research-platforms-translations.ts` (13 locales). Coded against the B3 contract before the backend landed.

## A promised search keeps the page waiting (ADR-227, 2026-11-28)

`StreamEventType.SEARCH_CONTINUATION` clears the live text (`use-chat-stream.ts`) and stamps `searchContinuationAt`,
which refetches the messages so the stored promise shows while the answer streams. `isPendingSearchPromise`
(`utilities/search-continuation.utility.ts`) makes `use-thread-detail.ts` keep waiting past a promise and re-arm after a
reload. No new UI string. Test: `use-thread-detail.test.tsx` "keeps waiting while the last answer only promised a search".

## File names and file cards (owner report 2026-11-28)

The API-kind list also offers `BLUESKY_SEARCH`, `MASTODON_TAG` and `LEMMY_SEARCH` (2026-12-18): for the two federated kinds the row's first domain is the instance. API names are product names, so their labels are not translated; those rows are used by Deep research jobs only.

- A file name in a tile or card uses `FileNameLabel` (`components/chat/file-name-label.tsx`): one line, clipped with
  `truncate-fixed`. Plain `truncate` wraps anywhere on touch screens (globals.css) and broke a long name into one
  syllable per line inside a fixed-height tile, overflowing the composer tray. The label is `w-fit`: as a full-width
  block an Arabic name stood at the far edge of an English card, away from its icon.
- A card with its own surface inside the user bubble sets its own text colour (`bg-card text-card-foreground`,
  `bg-muted text-foreground`): the bubble is `text-primary-foreground`, which in dark mode is dark, so the name and the
  Open / Download buttons were dark on a dark card. Checked in a phone browser in both themes.

## Big files and long answers in the work log (ADR-231, 2026-11-28)

`NarrationKind.LONG_INPUT` (params `name`, `parts`, `done`) renders "Reading all N parts of X" / "Read D of N parts" /
"Read all N parts"; `LONG_OUTPUT` (`part`) renders "The answer is long — writing part N". Keys `narration.longInput*`
and `narration.longOutputPart` in all 13 locales; test `narration-long-input.utility.test.ts` checks every locale. The
Threads topic box takes up to 1,000,000 characters (`THREAD_TOPIC_MAX_LENGTH`).

## Model size beside every model name (ADR-234, 2026-11-28)

Every model list writes "1M context · 750B params" beside the name. Rules for keeping it that way:

- **One formatter, one place.** `utilities/model-scale.utility.ts` (`formatTokenCount`, `formatParameterCount`,
  `resolveModelScale`, `buildModelScaleText`, `buildModelSizeLookup`). 128000 is "128K", 2048 "2K", 1048576 "1M",
  7.6 "7.6B", 1000 "1T"; the decimal reading wins when clean, else the binary one. Digits and K/M/B/T are Latin in
  every locale on purpose (an Arabic-Indic digit glued to a Latin letter reorders in a right-to-left row); only the
  words are translated (`modelScale.*`, `locales/model-scale-translations.ts`, all 13).
- **The size is data on the row, built in the hook.** `useAvailableModels` (the choke point of every chat-style
  picker) sets `ModelSelection.scale = { label, title }` from the connector's window, `useModelSizes()`
  (`GET /routing/model-sizes`, cached ten minutes, `retry: false`) and, for a local file, the runtime's own string.
  `groupedModelsToPickerGroups` forwards it to `ModelPickerOption.scale`. A NEW picker built from
  `useAvailableModels` or `useModelSelector` gets it free; a list built from another source (the judge and critic
  hook, the Smart Router deployments) must call the same utility, as `useJudgeModelOptions` and
  `useSmartRouterSelectableDeployments` do. Lists that are not pickers use `useModelScaleFormatter`.
- **Unknown parts are omitted, never a dash or "?"**; both unknown renders nothing. A closed model shows the window
  alone. `title` carries the active share of a mixture-of-experts model.
- **The name wins, the size gives way.** In `ModelPickerItem` the size is under the name below `sm` (a 44px phone row has
  room) and beside it from `sm` up (`sm:flex-1`, basis 0, `truncate-fixed min-w-0`), so "GPT Oss 120b" never loses its
  "120b". Never give the size `shrink-0` and never `max-md:` (use `sm:` / `touch:`). `dir="auto"` keeps a right-to-left
  label in order; `data-testid="model-scale"`; `model-picker-item-scale.test.tsx` asserts the classes.
- **A provider the registry lacks** (HuggingFace, Groq, NVIDIA in development) borrows another provider's parameter count for
  the same model key (never its window): `buildModelSizeLookup`.
- **Not yet shown**: the public marketing model pages (`/supported-models`, provider pages; their data is server-side
  from connector-service) and the plan model-access editor (its `exposedModels` list is never populated by the page).

## Abuse protection: the admin screen, the user's history and the refusal (ADR-233, 2026-11-28)

- **`/admin/security/abuse`** ("Abuse protection", sidebar `nav.adminSecurityAbuse`) is a SIBLING of the Sign-up
  protection page, not a section of it: that page is about unauthenticated sign-up and already holds five cards, and
  its form is keyed by its own enum. Same gates: route `ADMIN_SYSTEM_VIEW`, saving `ADMIN_CREDIT_MANAGE` (without it
  the whole form is read-only). It reuses the `adminSecurity.*` save, saved, loading and range-error copy.
- Cards: the kill switch first, then triggers, suspension ladder, record retention. Controller
  `useAdminAbuseSettingsPage` composes `useSystemSettings`, `useAbuseSettingsForm`, `useSaveAbuseSettings`; one PUT per
  changed key. An empty number clears the row (default applies); `0` retention days is a real value (keep for ever).
- **The bounds mirror the service on purpose.** auth-service reads an out-of-range value as the DEFAULT without any
  error, so a looser form would "save" a number that does nothing. `admin-abuse.utility.test.ts` reads
  `abuse-defense.constants.ts` and fails on any drift in keys, defaults or bounds. The switch is read as the service
  reads it: empty is ON, any word but `true` is OFF.
- **User history:** `UserAbusePanel` (keyed by user id) inside the user detail dialog reads
  `GET /admin/users/:userId/abuse` (`useAdminUserAbuse`, `ADMIN_USERS_MANAGE`, the users page's own permission). It is
  read-only: lifting stays the existing Unban button. An unknown signal code is shown as the server wrote it (an audit
  trail drops nothing). A test that renders `UserDetailDialog` needs a query provider or must mock the panel.
- **Sign-up refusal:** `403 SIGNUP_UNAVAILABLE` -> `SignupFailureReason.SIGNUP_UNAVAILABLE`, copy
  `auth.signupUnavailable.*` plus the request reference; no sign-in / reset buttons in the alert (nothing says an
  account exists; the form's own Sign in link stays). It gives no reason, names no device and promises no retry
  (rules/43); `signup-unavailable.test.ts` keeps it that way. Never render the backend message.
- Copy for all three: `locales/abuse-defense-translations.ts` (13 locales).

## Mixed-direction text (2026-11-29)

Arabic answers on the English UI were laid out left to right, because nothing set
a direction. Direction now comes from the **text**, per block, not from the UI
locale.

- `utilities/text-direction.utility.ts` is the one rule: RTL when the first
  strong letter is RTL **or** RTL letters are at least 30% of all letters. Inline
  code and URLs do not vote; no letters means inherit. `dir="auto"` alone is not
  enough (first letter only), so do not use it for rendered text. Text fields are
  the exception: `textFieldDirection(value)` (`auto`, unset while empty).
- Markdown: `lib/markdown/rehype-text-direction.ts` runs **last** (raw →
  sanitize → highlight → direction) in `MarkdownRenderer` and
  `PublicMarkdownRenderer`. The sanitize schema allows **no** `dir`, so model
  HTML cannot set one.
- Code and `pre` are always `ltr` and isolated; Latin links, `kbd` and citation
  chips are isolated.
- A list item that reads the other way than its list keeps the list's `dir` (the
  marker follows the item's `dir`, and would leave the padded gutter) and puts
  its own direction on an inner `<bdi>`.
- Unrendered text (user bubble, streaming answer, raw reasoning) uses
  `components/chat/bidi-plain-text.tsx` (one direction per line), never a bare
  `whitespace-pre-wrap` element.
- Layout uses logical classes only (`ps-*`, `border-s-*`, `text-start`).
- A value with its unit ("25.5 ms") is wrapped in `<bdi>` with no `dir`, or a right-to-left line paints the unit first.
- Chat markdown passes `remarkCjk` (`lib/markdown/remark-cjk.ts`) after `remarkGfm`: bold beside Chinese or Japanese
  punctuation, and a bare address ending at the sentence's own punctuation. A new chat markdown renderer adds it too.

Details: `docs/05-frontend/mixed-direction-text.md`.

## Attachments never download big files to be drawn (2026-11-29)

- Chat, composer and library draw a picture only for an image under `FILE_LIBRARY_THUMB_MAX_BYTES`
  (5 MB, `isThumbnailableImage`), fetched once per file through `useFileThumbnailBlob`'s cache. Larger
  files and files whose details failed to load show a card that downloads only on tap.
- Choosing saved files in the library sends their ids only; nothing is re-uploaded or downloaded.
- The text viewer uses `GET /files/:id/chunks` (`useFileChunks`) and shows a "first part" note when cut.
- Only archive expansion makes a file an archive (`fileEntryCount`), not any stored details.
- Every upload goes through `useChunkedUpload` (chat and Files page): a file input calls `ingestFiles` or the hook, never a
  route of its own. Two small single-shot base64 calls to `POST /files/upload` exist on purpose, the mask editor PNG
  (`useMaskEditorDialog`) and the feedback attachments (`useFeedbackAttachments`); both end in the same server scan (the feedback ones are capped by
  `FEEDBACK_MAX_ATTACHMENT_BYTES`). Do not add a third, and never send a user's file as one base64 request: at phone speed it outlives the 30 s
  client timeout. The Highlight upload tab (`/highlights/uploads*`), the plugin import form (`/plugins/imports/preview/upload`)
  and the Live tab audio are the other byte-taking inputs. Every byte a user hands us is scanned server-side before it is
  used ([rules/73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md), the table in
  [`context/upload-entry-points.md`](../../context/upload-entry-points.md), the steps in
  [`skills/add-an-upload-path.md`](../../skills/add-an-upload-path.md)); the UI only shows the refusal, it never decides.

## Long text is read in one pass (2026-11-29)

Text a user, a model or a fetched page controls is never read by a regular expression that re-reads characters
from many start positions (nested or trailing quantifiers, `x+$` trims, link patterns): a 200,000-character
answer froze the tab for seconds. Use the scanners in `utilities/` (text-scan, char-trim, markdown-link-scan,
markdown-line-marker, atx-heading, thread-export-line, runtime-size-text); every replacement has a parity test
against the old pattern and a 200,000-character hostile time test (`docs/05-frontend/utilities-reference.md`).

## Oversized markdown tables are cut before the parser (2026-11-29)

micromark's table parsing is quadratic in the cells of the **whole document** (800 tables of 5x5 took 16.7 s), so
every `react-markdown` render calls `shortenMarkdownTables` first: `MarkdownRenderer`, `PublicMarkdownRenderer`
and `ThreadArticleMarkdown`. A new markdown renderer must do the same and add `rehypeShortenedTables`.

- Limits (`MARKDOWN_TABLE_LIMITS`): 500 body rows and 50 columns per table, 20 notes, and a per-document budget
  of 5,000 units (1 per cell, 1 per row, 3 per table; about 4,500 cells). A cell is the larger of what a row
  writes and what it draws. Within the limits the input is the **same string**.
- A cut table keeps its first part, then a note (13 locales) with a CSV built on click; formula-like cells get an
  apostrophe (`csvSafeCell`, `@claw/shared-types`: the one guard, no own pattern) and every cell is quoted. Past the budget a table is only in the download.
- Fenced, indented and raw HTML blocks are never cut. The line scan models only the CommonMark structure that
  decides this, including micromark's own quirks; `markdown-table-limit.parser.test.ts` checks it against the
  real parser with seeded random documents. Change a scan rule only with that test green.
- Details and known edges: `docs/05-frontend/large-markdown-tables.md`.

## Lab pages show the work log, and text direction everywhere (2026-11-29)

- A lab hook returns `narration` and the page passes it to `OrchestrationPageShell`
  (`lab-work-log-contract.test.ts` enforces it on all nine labs); the lab grid is two columns from `lg`.
- Model or user text in cards goes through `BidiPlainText` or `resolveTextDirection`; the Thread article runs
  `rehypeTextDirection` (lab cards, Compare and expanded raw views, work log, Thread article, board card, list
  row, comments, suggestions).
- A summary session opened from Live history shows card times as offsets from the video start:
  `LiveHistoryItem.summary` and `mediaStartAt` (sent by live-service) feed `liveHistoryClockOrigin`,
  `useLivePage.detailClockOrigin` and `LiveHistoryDetailDialog.clockOrigin`.

## Highlight Studio (`/highlights`, 2026-11-29)

- Routes: `/highlights`, `/highlights/new`, `/highlights/[jobId]`, `/highlights/youtube/callback`, `/admin/highlights`.
  Wire types and enums come from `@claw/shared-types`; never redeclare them. API: `repositories/highlights/*`.
- `/admin/highlights` has two tabs (Overview and settings, Jobs). The Jobs tab shows ONE page (10/20/50) with Previous/Next,
  reads nothing until it is open, and pages by cursor: never go back to "load more" that grows the DOM.
- `/highlights` itself (2026-12-05) has an Active tab (unchanged infinite scroll, `useHighlightHistory`, server-filtered to
  non-terminal jobs via `scope: 'ACTIVE'`) and a Previous-jobs tab (`useHighlightPreviousJobs`, `highlight-previous-jobs-panel.tsx`)
  with the same cursor Previous/Next paging as the admin Jobs tab, plus a debounced search box matching title, platform and
  status (`scope: 'PREVIOUS'` + `search`, both optional query params on `GET /highlights/jobs`). Keep the two tabs on
  separate query-key branches (`query-keys.ts`) so their caches never mix.
- Gates: `useFeatureAccess(HIGHLIGHTS)` (see "Product-feature access" below); the create form also needs
  `planAllowed`. Own jobs, downloads and deletes stay visible when new work is blocked. No route permission: the
  admin entry never depends on the switch.
- A clip always shows download plus title, description and one comma-separated tags string with copy buttons. Upload is
  offered only when `youtubeUpload === AVAILABLE` (for a YouTube-link job the server says AVAILABLE only with a connected
  channel and proves the video is on it, ADR-258; with none, `HighlightOwnYoutubeNote` shows one link line to
  `/highlights?panel=youtube`, `needsOwnYoutubeChannel`; `HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED` has its own sentence). The three declarations have no default,
  visibility starts PRIVATE, the rights tick is never saved and belongs to one probe token.
- **Spaced scheduled publishing (ADR-313).** The publish dialog offers "now" or "schedule": start time, gap (default 30,
  max 60 minutes) and a preview where each clip time is editable (`use-highlight-publish-schedule.ts`,
  `utilities/highlight-schedule.utility.ts`). Scheduled means Public; every previewed time is sent in `schedule.times`.
  The server enforces the limits (`HIGHLIGHT_SCHEDULE_*`); the browser copies only the defaults. A row shows
  "Scheduled for" only when the server returns `publishAt`. After upload, times change in YouTube Studio.

- **TikTok posting (ADR-314).** Routes `/highlights/tiktok/callback` (posts code and state once, ignored by the dev
  request log) and the TikTok card on `/highlights`; admin app keys on `/admin/highlights` (the secret is write-only).
  The dialog follows TikTok's Content Sharing Guidelines: creator info is read on every open, the nickname is shown,
  privacy has NO default, comment/duet/stitch start unchecked, the commercial toggle starts off (branded content cannot
  be private) and nothing is sent without the consent tick. Never preselect or remember any of these. Times reuse the
  YouTube schedule helpers; the 60-minute hold and the daily roll-over are shown as estimates, the server decides.
  After posting, only the posted shape's files may be deleted, never promise the whole clip is. UI:
  `components/highlights/*tiktok*`, logic `hooks/highlights/use-*tiktok*` and `utilities/highlight-tiktok*.utility.ts`,
  words `lib/i18n/locales/highlights/tiktok/`. A refusal TikTok names is shown as a sentence: add its code to
  `HIGHLIGHT_TIKTOK_FAIL_REASON_KEYS`, the `HighlightTiktokFailReason` enum and `failReasons` in all 13 locales.

- A model name is shown through `highlightModelName` (the `models/` catalog prefix is not for people). "Best first"
  sorts by `rank`; live-service ranks by score, so never re-rank in the browser.
- Model, research and server text: text nodes with `resolveTextDirection` / `BidiPlainText`. Errors are shown by CODE
  (`constants/highlight-error.constants.ts`), never the server message. A new code fails the typecheck until mapped.
- Media: only a URL under `/api/v1/highlights/media/` is played or downloaded (`resolveHighlightMediaUrl`); one player
  at a time. The job stream writes into the query cache; if it is lost, a poll of 10 s runs at most 360 times.
- Copy: one file per locale in `lib/i18n/locales/highlights/`, typed by `HighlightsLocaleTranslation`.
- **Plan limits are read live (ADR-256).** `/highlights` (header, only while `featureAvailable`) and `/highlights/new` step 1
  draw `HighlightPlanLimits`: "X of N Highlight jobs used this month", longest video, clips per job and the daily cap
  from `GET /highlights/config`, plus a "Compare plans" disclosure that fetches `GET /highlights/plans` only once opened
  (`useHighlightPlansCompared`), marks `entitlements.plan.slug` with "Your plan" and links to `/plan`. The pricing
  cards carry one line per plan (`PlanHighlightLine`, matched by slug, none without data). Words live in the
  `highlightPlans` namespace (`lib/i18n/locales/highlight-plans/`), never in `highlights/*.ts`; figures go through
  `utilities/highlight-plan-limits.utility.ts` (`Intl` numbers and units, `pluralText`), never `'{n} minutes'`.
- **Own YouTube videos (ADR-260).** Step 1 shows `HighlightOwnVideoPicker` ("Pick one of my YouTube videos") only when
  `wizard.youtube.accounts` (ACTIVE channels; the page reads them on step 1 too) is not empty. `useHighlightOwnVideoPicker`
  lists `GET /highlights/youtube/videos` by cursor only while open (`gcTime: 0`: nothing kept in the browser either);
  a row (`HighlightOwnVideoRow`) is the title and length as text (no remote image, never a thumbnail) plus an "Open in
  YouTube Studio" link (`highlightYoutubeStudioUrl`, new tab, `noopener`) for downloading the original when YouTube blocks
  our server. Choosing a row calls `useHighlightSourceStep.pickVideo(watchUrl)`: it fills the link field, returns to the
  link tab and runs the SAME probe as Check, so "Upload the file instead" still applies. Ids become addresses only through
  `highlightYoutubeWatchUrl` (pattern-checked). A list failure about the channel (`REAUTH_REQUIRED`, `ACCOUNT_NOT_FOUND`,
  `HIGHLIGHT_PICKER_CHANNEL_ERROR_CODES`) uses the reconnect sentence; any other says `highlights.youtube.pickerError`.
  Step 4's auto-upload checkbox needs no special case: the probe answers `AVAILABLE` for a YouTube link with a connected
  channel. On the finished job `HighlightAutoUploadNote` shows the existing message of `job.autoUploadNote` (an error
  code the server kept when nothing was uploaded because the video is not on the channel). An unanswered ownership check
  is `HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED` -> `highlights.errors.youtubeOwnershipUnverified`.
- The YouTube callback exchange is a `useQuery` on purpose: it is sent once in Strict Mode and its result is not lost.
- `HIGHLIGHT_YOUTUBE_CONSENT_VERSION` comes from `@claw/shared-types` (live-service refuses any other version).
- Policy switches added after version 1 (`wordTimingEnabled`, ADR-247) are optional: an absent one shows as ON and is
  saved only when the admin touches it, because an older live-service refuses a version with a key it does not know.
- **ADR-272 (2026-12-04):** `HIGHLIGHT_POLICY_ADDED_FIELDS` has seven more optional integer or MiB rows
  (`freeMaxOpenUploadBytesPerUser`, `freeUploadSharePercent`, `failedUploadRetentionHours`, `uploadsPerDayFloor`,
  `youtubeMaxAccountsPerUser`, `youtubeOpenPublicationsPerUser`, `maxSearchesPerJob`); the largest upload is a
  `GIBIBYTES` row (whole GiB, up to 20, label `highlights.admin.maxUploadGib`); `HighlightPolicySwitch.YOUTUBE_DOWNLOAD`
  (`youtubeDownloadEnabled`) is ON when absent. The browser waits longer for the safety check of a file above clamd's
  limit (`highlightUploadPollMax`, still bounded) and `HIGHLIGHT_YOUTUBE_DOWNLOAD_DISABLED` / `DOWNLOAD_DISABLED` map to
  "upload the file instead". New strings in 13 locales; the default of each row is the grey placeholder from the server.
- **`youtubeDownloadScopeEnabled` (ADR-237 addendum 2026-12-02)** is the one added switch that is OFF when absent:
  `HIGHLIGHT_POLICY_SWITCH_DEFAULTS` holds each switch's absent value and `HIGHLIGHT_POLICY_SWITCH_HINTS` the short
  explanation under it (experimental, undocumented by Google, unused, an extra permission for users, a review may ask).
  The YouTube card shows one small line when the account view has `downloadScopeGranted === true` (absent from an older
  server = nothing). New strings `highlights.admin.youtubeDownloadScope{Enabled,Hint}` and
  `highlights.youtube.downloadScopeGranted`, 13 locales. Tests: `admin-highlight-policy-switches.test.tsx`,
  `youtube-connection-card.test.tsx`.
- The admin YouTube app form trims the pasted client id and secret (the server refuses whitespace). Setup step 2 names
  BOTH scopes, `youtube.upload` and `youtube.readonly`, in every locale (`use-admin-highlight-youtube.test.tsx`). The
  owner's checklist is `docs/11-runbooks/runbook-youtube-upload-setup.md`.
- **Daily tokens (ADR-257).** A job uses the user's daily AI tokens. The price step draws `HighlightDailyTokensNote` from the
  optional `dailyTokensEstimate` (a figure, never a price; nothing when absent). A `TOKENS` pause (`highlightPauseMessageKey`)
  says the day's tokens are used, links to `ROUTES.PLAN` and resumes without asking for an amount; a `CREDITS` pause is the
  wallet only. `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED` (409) has its own message. Strings are in `highlights/*.ts` in 13 locales.
- **Results last 4 hours (ADR-249; 2 until 2026-12-02).** The hours come from the estimate and the job (`resultRetentionHours`); never
  put a number in an app string. Only the server says results are gone (`resultsExpired`); the browser's clock only
  counts down and reloads. See `docs/05-frontend/highlight-studio.md`, "How long results last".
- Spend is `walletChargeMicroUsd` through `highlightWalletMessage`, never `chargedMicroUsd` (reserved maximums). A
  video ClawAI covers (Free) asks no approval. `HighlightNarratedNote` stays on the new-job screen and price card.
- The picker shows only what `POST /highlights/models/eligibility` accepts; never re-derive eligibility in the browser.
- The judges list search (`buildParallelModelRows`, also Compare) matches name, model id, provider key and provider heading, every typed word (like the chat picker): "ollama" lists that provider. Never narrow it back to the display name.
- **A job can start from an uploaded video file (ADR-254, 2026-12-02).** Step 1 has the tabs "Video link" and "Upload a
  file" (`HighlightSourceStep`, `HighlightUploadPanel`, `useHighlightUpload`, `useHighlightSourceStep`). The file goes in
  raw 4 MiB parts (`postRaw`, which now takes a signal), each retried with backoff, resumed from `receivedChunks`; **the
  file name is never sent** and a job from a file reads "Uploaded file" with no watch link (`sourceKind`). The link
  failures `HIGHLIGHT_SOURCE_SERVER_BLOCKED` and `HIGHLIGHT_SOURCE_TIMEOUT` show "Upload the file instead"
  (`HIGHLIGHT_UPLOAD_INSTEAD_CODES`). Refusals of a file have their own sentences (`HIGHLIGHT_UPLOAD_ERROR_KEYS`,
  `highlights.upload.errors.*`). The policy switch `fileSourceEnabled` is optional like `wordTimingEnabled` (shows ON
  when absent, saved only when touched), and `maxUploadBytes` is an optional field written only when typed. The
  dev container needs the rebuilt `@claw/shared-types` (new runtime enums `HighlightSourceKind`,
  `HighlightUploadStatus`): copy its `dist` in and restart. Page note: `docs/05-frontend/highlight-studio.md`.
- **The upload belongs to the tab, not the page (2026-12-07).** Only `highlightUploadManager` starts, pauses or ends
  it; components read `useHighlightUploadStore` through hooks. Never cancel an upload on unmount. A new refusal of a
  file on the server gets its pre-flight mirror in `utilities/highlight-preflight.utility.ts`; limits come from the
  config answer, never a frontend number. The file name is stored in the browser only. Tests reset the manager with
  `resetHighlightUpload()` and mock the video-element probe (jsdom never loads media).
- **A movable floating panel uses `useFloatingPanel` (2026-12-07).** Drag, minimize, remembered place and on-screen
  clamping live there; mark the drag button `data-drag-handle`. A panel over the bottom navigation needs `z-50`.
- The admin policy editor takes its ranges from the policy's `bounds`; a new two-field server rule also goes into
  `HIGHLIGHT_POLICY_ORDER_RULES`.
- The dev container bakes the built `@claw/shared-types`: it may import new TYPES from it after a restart, a new
  runtime value only after its image is rebuilt.
- An upload row offers Retry only without a `videoId` and `videoIdRemoved`, and Cancel only below 100% (the server refuses it once the
  last part is on its way). Any action, also a refused one, reloads the clips (`canRetryHighlightPublication`,
  `canCancelHighlightPublication`). Page note: `docs/05-frontend/highlight-studio.md`.
- `npm run typecheck` is incremental and once printed nothing while 12 locale files were missing a key. After a
  dictionary change run `npm run typecheck -w @claw/frontend -- --incremental false`.

## The public Highlight Studio page (`/features/highlight-studio`)

- Copy: `constants/highlight-studio-marketing-content/<locale>.constants.ts`, server-only (rules/47). Screenshots:
  `public/marketing/highlight-studio/*.webp`, listed in `highlight-studio-marketing.constants.ts`; retake guide
  `docs/features/highlight-studio/marketing-screenshots.md`. A screenshot never shows a model name, a money figure,
  a plan limit or a user name.
- The demo video is a `marketing-videos.constants.ts` entry (`highlight-studio-demo`, under 4 MB, a test), shown by
  `await MarketingVideoSection(...)`. It is the only place the page shows model names (the model step). A replaced
  file needs a new name once deployed: `/marketing/videos/*` is cached as immutable.
- `launchNote` must equal `highlights.wizard.narratedNote` in every locale (a test). YouTube upload is NOT available:
  one FAQ answer says so and nothing else may mention uploading, until Google keys exist and a real upload ran.
- `HighlightStudioTeaser` (sync, takes `locale`) is the inbound link on the homepage, features hub, pricing and Live
  pages. Server components only: it reads the 13-language copy.
- **No plan number in the copy (ADR-256, 2026-12-02).** Jobs a month, the longest video and clips per job are admin policy.
  The page's per-plan section (`HighlightStudioPlanLimits`, id `limits-by-plan`) reads `GET /api/v1/highlights/plans` on
  the server (`fetchPublicHighlightPlanLimits`, `LIVE_SERVICE_URL`, `revalidate: 60`); `null` (unreachable, 503, bad
  body) means no section and no nav entry, never a figure of ours. `highlight-studio-marketing-no-plan-numbers.test.ts`
  fails on a number before a jobs/minutes/clips word or a bare policy number in any of the 13 files and the SEO copy.

## The OAuth callback query reaches no log (2026-11-29)

`/highlights/youtube/callback?code=&state=` (and its locale-prefixed form) is excluded from `next dev`'s request log
(`logging.incomingRequests.ignore` in `next.config.mjs`); nginx logs a fixed path for it and sends
`Referrer-Policy: no-referrer`. A new page that receives a secret in its query needs both. The nginx half and its
tooling test ship with the Highlight launch files.

## Product-feature access (ADR-242, 2026-11-30)

Page note: `docs/05-frontend/feature-access.md`.

- One answer: `useFeatureAccess(ProductFeature.X)`. Never read `featureAccess`, a role permission or a platform
  switch on their own. `isListed` draws entries, `canCreate` draws new-work buttons, `isLocked` adds the upgrade
  offer. It only shapes the UI; the server decides.
- Never put `/live` or `/highlights` back into `ROUTE_PERMISSIONS`: content already made must stay manageable. A
  page of its own uses `resolveFeaturePageView` (loading, not available, page).
- A new "start new work" button asks the hook; a manage button (open, download, unpublish, delete, export,
  disconnect, publish an approved draft) never does. Public Thread pages and the Board never call it.
- A sidebar entry for a feature carries `feature`; a tour or step about creating carries `requiresFeature`.
- Hook tests that render a component using the hook need a `QueryClient`, or mock `use-feature-access`.
- Refusal codes (`FEATURE_*`) are translated by `FEATURE_ERROR_MESSAGE_KEYS`; pass `{ translate: t }` to
  `showToast.apiError`, or the raw code is shown.
- Users pickers send `{ role }` or `{ roleId }` only when the role changed, and nothing without the role list.
- Highlight policy's optional keys (`HIGHLIGHT_POLICY_ADDED_FIELDS`) are written only when typed.

## The connector list is asked only with its permission (2026-11-30)

`GET /connectors` is `ADMIN_CONNECTORS_MANAGE` on connector-service. `useConnectors` and the dashboard query carry
`enabled: can(Permission.ADMIN_CONNECTORS_MANAGE)`, and the dashboard draws the "Active connectors" card only with
it (three cards otherwise). An unconditional query is a 403 in every ordinary user's console. A query behind a
permission-guarded endpoint takes the same permission in `enabled`; the chat pickers use
`/connectors/available-models` (`MODEL_USE_ALLOWED`) and need no gate.

Screen specs (feature access, dashboard, axe) and how to run them:
`docs/09-testing/e2e-testing-guide.md`.

## The research engine's public page (2026-11-30)

- It is the `NARRATED_RESEARCH` capability page; update it, never add a second research page. Claims and their
  evidence: `docs/features/research-engine/marketing-screenshots.md`.
- It has its own review date, `FEATURES_RESEARCH_REVIEW_DATE`. `research-feature-page.test.ts` pins its sections in
  13 locales and rejects wording about capabilities that have not shipped. Source-check claims carry their limits
  in the same section (ADR-243).

## Every model choice is the chat dropdown, never typed (rules/71, 2026-12-01)

- This is every place a person chooses a model, user screens and dialogs as much as admin pages. Steps:
  [pick a model with the chat dropdown](../../skills/pick-a-model-with-the-chat-dropdown.md). The guard
  `tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs` reads every screen and fails on a typed model box or a
  hand-built model list.
- A screen that selects an existing model uses `components/chat/model-picker.tsx`. For platform-paid chains (Live,
  Highlight Studio) use `usePlatformModelCatalog`, `platformModelChainView` and `PlatformModelPickerField`
  (`components/admin/platform-models/`). Never build a second catalog filter or connector-to-style map.
- The watchdog AI page (`/admin/security/watchdog/ai`) is a caller: `useWatchdogAiModelPicker` offers the chat models
  of the providers the service names. A refused save shows its own sentence for `AI_MODEL_UNKNOWN` and
  `AI_CATALOG_UNAVAILABLE` (`watchdogAiSaveErrorKey`), and "could not save" for anything else. It has no manual
  "analyse" button: the watchdog analyses alerts by itself and the screen only reads the result.
- A saved model the catalog no longer lists stays visible and marked; never replace or respell it. Match ids with
  `modelMatchKey` from `@claw/shared-utilities/model-match-key` (the subpath; never the package root in the browser).
- A new model-selecting screen adds a test that fails if it renders a text input, like
  `admin-highlight-model-chain.test.tsx`.
- The Smart Router add-entry form has no deployment id box: choosing the model binds it.
- A `ModelPicker` works inside a `Dialog` as it is: Radix registers the portalled list as part of the dialog's
  scroll lock, so it scrolls (`ai-action-dialog.test.tsx` pins this). Do not add a `modal` popover for it.
- The escalation builder uses the picker to ADD a step (`useEscalationModelPicker`, `value={null}`): what the chain
  already holds and image generators are not offered, and it disables at `MAX_ADDITIONAL_CHAIN_STEPS` (the primary
  model is step 1 of `MAX_CHAIN_STEPS`).

## Research budgets (`/research/governance`, ADR-248, 2026-12-01)

Admin page for research depth, per-plan limits, estimated unit prices, cost per user and per Thread and search
provider health. Gated on `RESEARCH_PROVIDERS_MANAGE` (what research-service enforces, plus the admin role). Controller
`useResearchGovernancePage` composes settings / plan limits / cost / health hooks. A plan row is added only by picking
a billing plan (`plansRepository`, needs `ADMIN_PLANS_MANAGE`), never by typing a slug. Prices and budgets are typed
in USD and sent as micro-USD; an unreadable box refuses the save instead of saving 0. Copy is one file per locale in
`lib/i18n/locales/research-governance/`.

ADR-251 adds the speech-to-text switch (depth card) and each plan's media minutes. Both are hidden when the service
does not send them. `Switch` forwards `aria-label`, `aria-labelledby` and `aria-describedby` (2026-12-03: it used to drop the last two, which left the level-5 switch unnamed): name a switch with `aria-label` when the words are a translation key, with `aria-labelledby` when a visible text already says it, as the memory card does.

## A model row says who sees images (2026-12-01)

- `ParallelModelRowView` (Highlight Studio judges, chat Compare, Consensus, in-thread compare) shows
  `ModelSeesImagesLabel` under the name of every row whose catalog badges include Vision. Words and an eye, never the
  icon alone. It sits under the name because the 260px Compare column has no room beside it: do not move it into the
  name's line.
- Ask `modelSeesImages(row)` (`utilities/media-capabilities.utility.ts`); never read the badge list by hand and never
  guess from a model name. The flag comes from connector-service, which stores what the provider reports.
- A counted phrase uses `pluralText` and `fillPluralForms` (`highlights.estimate.sourceMinutes`), never
  `'{n} minutes'`.

## Compare paths without the language (2026-12-01)

Every portal address is `/<language>/...`, and in the browser `usePathname()` keeps that prefix, while routes,
sidebar entries and breadcrumbs are written without it. Navigation reads `useAppPathname()`
(`hooks/common/use-app-pathname.ts`); the sidebar marks the current entry with `aria-current="page"`. A test that
mocks a bare path cannot see this bug: mock a prefixed one (`localized-navigation.test.tsx`).

The route gate had the same mismatch from `6ebdb4e58` (2026-07-26) to 2026-12-01 and drew every gated page for
everyone. It reads `useAppPathname()` now; see the next section.

## The route gate is on, and nobody is sent into it (2026-12-01)

- `useRoutePermissionGuard` compares the path **without** its language. A guard test must mock a prefixed path.
- It never redirects. While a plan, or a profile without its permissions, is loading, it is a spinner, never the
  page. Two refusals, two answers: when ONLY the plan lacks the page (`lockedPlanFeature`: role allows it, plan was
  read and does not include it) `PortalContent` shows `PlanLockedOffer` (`featureAccess.locked.title` +
  `featureAccess.reason.PLAN_LOCKED` + the button to `/plan`). A role refusal, or a plan that could not be read, is
  `AccessDenied`. Never tell a plan refusal to "ask an administrator".
- `PlanLockedOffer` is also what `FeatureGateNotice` draws for a locked product feature: change the offer there. Do
  not give a refused page the product-feature body, which promises that existing work stays manageable.
- **The dashboard needs `VIEW_DASHBOARD`, which the seeded `USER` role does not hold (owner decision: keep it so).**
  Every "home" button, remembered `returnTo` and sign-in redirect asks the one helper,
  `utilities/home-route.utility.ts` (`useHomeDestination()`, `resolveRouteForUser()`): the dashboard with the
  permission, Chat without it, and the button label matches (`HomeLabelKey`). `ordinary-user-navigation.test.tsx`
  fails on a new file that names `ROUTES.DASHBOARD`.
- A link outside the sidebar to a gated page asks `useCanOpenRoute()` and is not drawn when the answer is no.
  Static links (the PWA manifest shortcuts) may only name pages the seeded `USER` role can open.
- That test also walks every sidebar and bottom-bar link, with the grants read from auth-service's
  `USER_DEFAULT_PERMISSIONS`, so a new gated link or a removed grant fails the build.
- A tour is never offered or listed on a refused page.
- `PATCH /users/me/preferences` answers without `permissions`: `preferencesService` merges it into the stored
  profile. Never pass a user object that may lack `permissions` to `setUser`.
- Browser proof: `tests/e2e/route-gate.spec.ts`.

## Shared primitives and accessibility (2026-12-01)

- `DialogContent` sends focus back to whatever opened it (`useDialogReturnFocus`), because a dialog opened by state
  has no `DialogTrigger` for Radix to remember. A caller's `onCloseAutoFocus` with `preventDefault` still wins.
- `ToastClose` carries `CloseLabel`. An icon-only button always needs a name.
- Status text in the light theme takes an 800 shade with a `dark:` token (`Badge` success/warning/info, `Alert`
  titles, dashboard status pills): the bright status tokens on their own tint are 2 to 3.2:1.
- A box that scrolls and holds nothing focusable is a `ScrollRegion` (`components/common/scroll-region.tsx`): a tab
  stop only while it overflows. Never add `tabIndex` to a plain `div`.
- A link with visible title and description takes its name from that text: no `aria-label` that leaves part out.

## Platform speech-to-text costs (`/admin/speech-costs`, 2026-12-01)

Read-only report of file-service `GET /files/admin/transcription-costs` (`ADMIN_USAGE_VIEW`, gated in
`ROUTE_PERMISSIONS`; the API also requires the admin role). `useAdminSpeechCosts` reads once per period (7, 30 or 90
days, UTC; no polling) and `utilities/speech-cost.utility.ts` turns the report into cards and four tables (day,
source, provider, model). A new stored source gets its label in `SPEECH_COST_SOURCE_LABEL_KEYS` and all 13
`lib/i18n/locales/speech-costs/` files; until then it shows as stored. The four outcome columns add up to the
calls; "Estimated" is counted across them, so never add it to them.

## Deep research (`/deep-research`, ADR-253, 2026-12-01)

Background research jobs. Gated on `RESEARCH_USE`; research-service also asks the research unlock and a per-plan job
row. Entry: `DeepResearchComposerLink` in `composer-research-panel.tsx`, drawn only when eligibility says the plan has
it and `useCanOpenRoute` allows it (composer specs mock the link). Poll only while a job is active. The start form
must show who pays and needs the consent box. "Use in a new chat" creates a thread, then attaches the job to it.
The admin card lives on `/research/governance`; Free is never offered. Copy: `lib/i18n/locales/deep-research/`.

## The privacy page ends with a YouTube and Google sign-in section (2026-12-02)

Google's OAuth review reads `/privacy`. Its fifth section (`youtube`, copy in `constants/public-launch-content/youtube-privacy-section.constants.ts`,
13 languages) must stay true to `apps/claw-live-service`'s YouTube connection: both scopes, what is stored, the 30-day rule,
what Disconnect removes. Say only that, never how the service runs, and never the optional download permission. Keep the
literals `YouTube API Services`, `youtube.readonly`, `youtube.upload` and `30` in every language and the three Google links
as real anchors (`PublicLaunchSectionExtras`, rel noopener); `public-launch-youtube-privacy-section.test.ts` guards them.
Doc: `docs/05-frontend/seo-content-architecture.md`.

## Dead links, the research runs list and the bare CTA buttons (2026-12-03)

- `app/__tests__/internal-links-resolve.test.ts` fails on any `ROUTES` entry, literal link or service-built URL that names
  no `page.tsx`. A new link to a page that is not built yet fails the build, which is the point. `/agent/pair?code=` (the
  device-code verification link agent-service sends) is a page now: it shares `ConnectDeviceView` with `/agent/connect`.
  Doc: `docs/05-frontend/routing-and-pages.md` section 8.
- `/research/runs` held 30 runs of up to 40 evidence items with ~6 KB snippets: 2.4 MB of text in the DOM, 22 s of main-thread
  blocking on a phone at 4x CPU. `EvidenceViewer` takes `maxSnippetChars` and the list page passes
  `RESEARCH_RUN_SNIPPET_PREVIEW_CHARS` (600); the single-result callers (chat run details, deep research) still show the whole
  snippet. After: 7 s and 0.35 MB. 2026-12-03: research-service now cuts the LIST's snippets to 600 chars
  (`snippetTruncated` on a cut item; the detail route and every other caller keep the whole text) and leaves
  `items[].structured` out of the list, and
  `useResearchRuns` polls (`QUERY_POLL_LIVE_MS`) only while the list holds a `RUNNING` run younger than
  `RESEARCH_RUN_POLL_MAX_AGE_MS` (10 min, so an orphaned row never polls forever); otherwise `refetchInterval` is
  `false` and window focus or reopening the page refetches (`hasActiveResearchRun`, `use-research-runs.test.tsx`). A failed
  load is retried at the same beat, at most `QUERY_POLL_ERROR_MAX_ATTEMPTS` (6) times, then waits for focus.
- `editorial-comparison__cta-secondary` is ink on paper bare and paper on ink inside `__cta` (it was paper on paper bare, so
  invisible). Test: `editorial-cta-buttons-contrast.test.ts`. Doc: `docs/05-frontend/styling-guide.md` section 10.
- Browser proof (local stack, throw-away accounts): `tests/e2e/internal-links-crawl.spec.ts`, `tests/e2e/research-live-a11y.spec.ts`.

## A file's own type never decides what a `blob:` URL renders (2026-12-03)

A `blob:` URL is our origin, so a blob typed `image/svg+xml` or `text/html` that reaches a tab (View, "Open", a middle click
on a download link, "open image in new tab") is a document of the app. Under the production CSP its inline script is
blocked, but the page is still drawn on our origin and a `meta refresh` redirects it; with the dev CSP it reads
`localStorage`.

- **Every `URL.createObjectURL` of bytes the app did not compose is `URL.createObjectURL(toSafePreviewBlob(bytes))`**
  (`utilities/safe-preview-blob.utility.ts`: png, jpeg, gif, webp, avif, bmp, PDF, audio and video kept, text-like to
  `text/plain;charset=utf-8`, everything else to `application/octet-stream`). Do not write a second retype helper and do not add an
  opt-in flag: `useAuthenticatedFileBlob` had one and its other callers stayed open.
- The server's type may still decide what is drawn and which extension a download gets (`WorkspaceObjectContent.mimeType`,
  `ensureFilenameExtension(name, blob.type)` before the retype); it is never the blob's type.
- An SVG is therefore not drawn from its bytes: `isThumbnailableImage` refuses it (file card) and the file viewer shows
  its source as text.
- Guard: `lib/security/__tests__/blob-url-sinks.test.tsx` parses every non-test source file. Any `createObjectURL`
  token that is not a direct `URL.createObjectURL(toSafePreviewBlob(...))` fails (aliases and `?.` too), as does a new
  `srcDoc` frame. Its lists name the save-only exports of app-composed text, the two files that may pass a `safeBlob`
  variable and the one `srcDoc` file.
- The Gmail dialog's `srcDoc` frame is `sandbox="allow-same-origin"`; never add `allow-scripts` (same test).

## Forced password change and default toast titles (2026-12-03)

- `usePreferenceBootstrap` calls `replaceLocale` only when the address language differs from the stored one. On a full
  load its effect runs after the child `PasswordRotationBanner`'s redirect, so a same-path replace cancelled the forced
  change and left the page open (`forced-rotation-full-load.test.tsx`). Never add an unconditional navigation to a
  `PortalShell` effect.
- **Every service refuses a flagged token** (ADR-265, 403 `PASSWORD_CHANGE_REQUIRED`). It is never a sign-out and the
  server sentence is never shown. `lib/password-change-gate.ts` answers it for the axios client and `connectSse`:
  `GET /auth/me` decides; flagged marks the auth store, a stale token is refreshed once. `showToast.apiError` stays
  silent for it and `ApiClientError.message` is empty.
- **While flagged, nothing is asked that would be refused.** `PortalContent` draws only the change page
  (`usePasswordChangeHold`), and every query or timer mounted in the shell takes `useIsPasswordChangePending()` in
  `enabled`. A new shell-level call does the same. The change itself invalidates every query.
- `change-password.schema.ts` messages are i18n keys; `ChangePasswordCard` renders `t(message)`.
- `showToast` has no translator: a toast without a title carries `titleKey` (`common.error|success|info|warning`) and
  `useToasterViewport` translates it. Never write an English default title in a utility.

## Device findings: direction, top bar, tap targets (2026-12-03)

- **Radix needs to be told the direction.** `LocaleDirectionProvider` (`components/ui/locale-direction-provider.tsx`,
  mounted in `app/providers.tsx`) passes the locale's direction to every Radix control. Without it `Tabs` and `Select`
  stamp `dir="ltr"` on their own box in Arabic and Persian: panels not mirrored, dates scrambled, pager arrows inward,
  the switch knob off its track (`rtl:` still matched through `<html dir>`). A test that renders a Radix control for an
  RTL language wraps it in `Providers` or the provider (`locale-direction-provider.test.tsx`).
- **Top bar title and breadcrumb use `truncate-fixed`**, never `truncate`: on touch `.truncate` wraps anywhere and
  stacked one letter per line over the page at 844x390 and on tablets.
- A link standing alone takes `touch:inline-flex touch:min-h-11 touch:items-center`; `touch:py-2` on `text-xs` is 32px.
- A stored enum is never printed: research runs use `researchRunWorkflowLabel` / `researchRunStatusLabel`
  (`research.runs.workflows.*`, `.statuses.*`), a Highlight platform uses `highlightPlatformName`. Dates take the app
  `locale`, not the browser's.

## Research views never print stored text or codes (2026-12-03)

- A stored warning, error or trace message is **never** rendered. `describeResearchWarning(s)`
  (`utilities/research-warning.utility.ts`) maps each shape research-service writes (old rows included) to one
  translated `researchNotice.*` sentence plus an address or host list shown in `<bdi dir="ltr">`
  (`ResearchNoticeLine`); anything unknown is `research.evidence.warningGeneric`. No vendor name, HTTP status or code.
- A new service sentence or `ResearchErrorCode` gets its line in `constants/research-warning.constants.ts`
  (the utility test reads the service's code enum, so a new code fails the build). Rules are anchored and linear.
- That guard reads the enum in research-service, so a change there alone can turn the frontend tests red: run
  `research-warning.utility.test.ts` from this folder whenever a research error code is added.
- Workflow, mode, source, tool, provider kind, trace phase and status are words from
  `utilities/research-evidence-label.utility.ts`, never the stored value. The chat message provenance line and the
  platform test result use the same helpers.
- Titles, snippets and intents take `dir={resolveTextDirection(x) ?? 'auto'}`; addresses are `dir="ltr"`.
- The service's API still returns the English text (the answering model reads it); only the UI maps it.
- Warning rows wrap anywhere (`[overflow-wrap:anywhere]`) and a source address is 44px tall under `touch:`.

## Top bar title width and table direction (2026-12-03)

- The secondary top bar controls (currency, language, tours, feedback, theme) are inline only from
  `@min-[60rem]` of the bar's content box; below it they are in the "More" panel (`topbar.tsx` and
  `topbar-overflow-menu.tsx` change together). Do not lower it: from `@3xl` an 844px landscape phone left the page
  title 0 to 16px wide. `@5xl` is too high: a 1280px laptop beside the sidebar has 61rem. A new top bar control is
  re-measured with `tests/e2e/topbar-title-table-rtl.spec.ts`.
- Every table aligns with logical classes (`text-start`, `text-end`, `ps-*`, `pe-*`), never `text-left`/`text-right`:
  headers stayed left aligned in Arabic. `components/ui/__tests__/table-logical-direction.test.tsx` scans every file
  that draws a table.
- A `th` follows its table's alignment through one base rule (`th { text-align: inherit }` in `globals.css`); without
  it the browser centres every header that names no alignment. Add `text-end` / `text-center` only on purpose
  (`app/__tests__/table-header-alignment.test.ts`; the e2e spec above measures five admin tables).
- A table with a column of several buttons gives the button wrapper a minimum width (`/admin/users`: `min-w-56`, cell
  padding `px-2`); squeezed to its min-content it stacked seven buttons into 358px rows.
- A list of words in a sentence is joined with `formatLocalList(items, locale)`, never `join(', ')`
  (research tool lists). The research source chip reads `Method: {strategy}`; a label must not repeat the source
  line's words ("Page read" then "Read via").

## Codes and names on screen (2026-12-03)

- A value the API sends as a code (routing mode, download status, lifecycle, privacy class, modality, domain,
  route stage, provider, platform) is never printed. Read it with `codeLabel(KEYS, code, t)`
  (`utilities/code-label.utility.ts`), which shows an unknown code as it came, or the brand helpers
  `providerDisplayName`, `routerProviderName`, `highlightPlatformName`. Words: `codeLabels.*`
  (`locales/code-labels-translations.ts`, 13 locales).
- A user's or a page's text (file and archive names, source titles, snippets) is isolated: `<bdi>`, or
  `dir={resolveTextDirection(x) ?? 'auto'}` on a block; addresses are `dir="ltr"`. A one-line name uses
  `truncate-fixed`, because plain `truncate` wraps on touch.
- The top bar breadcrumb shows by the bar's width (`@2xl`), not the window's: beside the sidebar a 768px tablet has a
  512px bar and the crumbs cut the page title off.
- Automation run statuses, the fixed abort text and a refused resume are `codeLabels.chainRun.*`;
  `ARCHIVE_STAGING_FAILED` and `ACCOUNT_DELETED` are `codeLabels.apiErrors.*`. The archive password dialog reads the
  refusal code (`ARCHIVE_PASSWORD_STATUS_BY_ERROR_CODE`): a staging failure used no attempt.

## Security Watchdog admin dashboard: `/admin/security/watchdog`

Pages: overview, dashboard, alerts, events, heartbeats, insights, actions, suppressions and `addresses/[ip]`. How they
are built: [watchdog UI](../../docs/05-frontend/watchdog-explorer-ui.md); what the numbers mean:
[dashboard guide](../../docs/05-frontend/watchdog-dashboard-guide.md).

- New screens: `dashboard` (attack funnel, top attackers, probe families, needs attention, self-test), `suppressions`
  (time-boxed rules and false positives) and `addresses/[ip]` (one address: location, tags, history, timeline).
  Alerts and events show the attack outcome; alert detail adds triage (notes, snooze, resolve), and grouped
  refused-at-edge noise sits in its own view.
- Data: `repositories/admin/{security-watchdog,security-watchdog-triage,watchdog-address,watchdog-dashboard,watchdog-timeline}.repository.ts`.
  One page controller hook per page under `hooks/admin/use-watchdog-*`; components in `components/admin/watchdog/`.
- Gated on `Permission.ADMIN_SYSTEM_VIEW`; the service itself requires the admin role.
- A failed or malformed answer shows an error, never an empty "all fine".
- Words, 13 locales: `security-watchdog-translations.ts` and `watchdog-{attack,triage,dashboard,address,kind,saved-filter,timeline}-translations.ts`.

## Registry settings page (ADR-295, 2026-12-12)

- `/admin/settings/[scope]` is the ONE page for every service registry setting; a new setting appears with no frontend edit.
- A confidential setting shows "hidden" for its value and history to a viewer who may not change it (2026-12-30).
- `chat.agentOtherChatsMaxTokens` (ADR-325, the most a coding agent step may take from other chats) and `chat.agentHistoryMessages` (ADR-325 amendment, how many of the newest rows one coding agent step reads) have their 13-language text in `lib/i18n/locales/registry-setting-text/chat.ts`.
  A new scope also needs a name in `registry-setting-scope-translations.ts`: the area menu shows it, not the code.
  Never add a per-feature settings screen or write a bound, default or range in the frontend: validate with the `min`,
  `max` and `options` the server sent (`utilities/registry-settings.utility.ts`) and show the server's own sentence.
- Reading is `ADMIN_SYSTEM_VIEW` (route), writing `ADMIN_SETTINGS_MANAGE` plus the row's `canEdit`. Every write sends
  `expectedVersion` and a reason; a 409 says "changed by someone else" and offers Reload. A `model_id` setting uses the shared
  `ModelPicker` (rule 71). Wire enums are mirrored in `enums/registry-setting.enum.ts`: change them with the package.
  Note: [`docs/05-frontend/admin-registry-settings.md`](../../docs/05-frontend/admin-registry-settings.md).

## Research providers screen: edit (2026-12-17, slice `sp-edit-screen`)

- `/research/providers` creates, **edits**, tests and deletes search providers (`PATCH /research/search-providers/:id`). Only an admin
  sees a write control; the list is the shared `DataTable` with a search box and the shared `Pagination`.
- A save sends **only the fields that changed** against the provider as it was when the dialog opened
  (`buildResearchProviderUpdate`). The API key is write-only: the field starts empty, "a key is stored" is a hint, empty keeps the stored
  key. The kind cannot be edited (the update route does not take it).
- Every failure is a translated sentence chosen by status (409 name taken, 400 refused, 404 deleted by someone else, else generic); the
  server's text is never shown. A test shows a fixed sentence plus the latency, never the provider's reply. Delete asks first.
- Form parts are small and reusable (`research-provider-connection-fields.tsx`, `research-provider-limits-fields.tsx`) for the template form
  of slice `sp-form-templates`. Words: `researchProviderEdit.*` in `research-provider-edit-translations.ts` (13 locales).

- **Deep research (ADR-307):** the Usage page row (`billing.features.DEEP_RESEARCH`) and the catalogue price appear only while the server setting `deep_research.public` is on; the five `auth.deepResearch*` registry settings have 13-language text in `lib/i18n/locales/registry-setting-text/deep-research.ts`.

- **Deep research price and size on the plan form (2026-12-17):** `plan-deep-research-fields.tsx` has an optional per-plan price in USD (empty = the global price; sent as `deepResearchOveragePriceMicroUsd`, null clears it) and shows what Standard and Large mean today, read from the `research.deepAdmission.*` registry settings through `use-deep-research-size-facts.ts` (clear help text when unreadable). `plan-deep-research-line.tsx` formats the catalogue price in the display currency (rule 45); the charge stays USD.

## Deep research in chat (ADR-307, 2026-12-17)

- `ResearchMode.DEEP` is the last entry of the research dropdown. Every surface with the dropdown passes `deepResearch=` from
  `DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.X]`; flip a surface to `true` only after its backend takes the mode, and add
  its row to `context/chat-surface-parity-map.md`.
- The entry exists only when `GET /research/deep/eligibility` says the feature is on (`buildDeepResearchEntry`); off means no entry.
- A send in this mode goes through `useDeepResearchSendGuard` (server preflight warnings, paid confirmation every time, top-up
  refusal). Never send `confirmedPaid` without the box; it goes with `confirmedPriceMicroUsd` and a `clientRequestId` made once
  per press. The composer returns to AUTO after one send.
- A message with `metadata.type = 'deep_research'` (job id at `metadata.deepResearch.jobId`) renders `DeepResearchBubbleLazy` (progress, then the report). Polling stops while
  the tab is hidden, when the job ends and past the age bound. Lazy-load new dialogs and cards here.
- Copy lives in `lib/i18n/locales/deep-research-chat/` (13 languages). Never name a provider or an internal target in it.
- Full notes: `docs/05-frontend/deep-research.md`.

## Search providers: choices and out-of-credit notice (2026-12-17)

- The chat composer reads `GET /research/search-providers/choices` (`useResearchProviders`, type `ResearchProviderChoice`: id, kind, name, enabled). The full provider list is admin only (`useResearchProviderAdminList`). The bell shows `SEARCH_PROVIDER_OUT_OF_CREDIT` (13 locales in `notifications-translations.ts`).

- **Add-from-template screens (2026-12-17):** `ResearchProviderTemplateToolbar` (add from a template, set a vendor key), `ResearchProviderRowActions` (needs-key and out-of-credit badges, Try, Duplicate, clear out-of-credit; the table's Delete asks first through `ResearchProviderDeleteConfirm`, which names what else uses the provider (`GET :id/usage`) and archives on the server). Simple mode is template, name, key; the rest sits under a folded "Advanced". The key is a `PasswordInput`, cleared from the form the moment it is sent, never shown again. Words: `researchProviderTemplates.*` (13 locales, `research-provider-template-translations.ts`); failures map to fixed sentences, never server text. The page mounts the toolbar in its header actions and the row actions in each table row (`<ResearchProviderTemplateToolbar />`, `<ResearchProviderRowActions provider canWrite />`). The edit dialog asks for a new key when the address moves to another host (`needsKeyForNewHost`; server code `SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST` shows the same fixed sentence).

## Provider kinds are served, not listed (2026-12-17)

The research provider kinds, their labels, brands and default URLs come from research-service (`useResearchProviderKinds`, admin
`useResearchProviderKindDetails`); there is no kind enum or label map in the frontend. A kind the server adds later shows a readable
fallback label and no brand. Component specs get the catalogue from the global mock in `tests/setup.ts`.

### Deep research on every surface (rule 59, 2026-12-17)

- Compare, in-thread Compare and the nine labs all offer the entry (every row of `DEEP_RESEARCH_SURFACE_SUPPORT` is `true`). A new
  surface with the dropdown adds its row and passes the flag; `deep-research-surfaces-entry.test.tsx` fails on a menu or chip without one.
- One path: `useOrchestrationComposer(disabled, prompt, selectedModel)` gives `guardedSend` and `deepResearchGate`; a lab hook sends inside
  `composer.guardedSend((extra) => send({ ...payload, ...extra }))` and `OrchestrationPageShell` draws the box once. Compare and in-thread
  Compare use `useDeepResearchSurfaceSend` the same way. Never add a second guard or a lab-only confirmation.
- The accepted answer may carry `deepResearch: true`: the send hook calls `useDeepResearchHandover().handOver` (opens the thread page) and
  hides the answer with `withoutDeepResearchStart`, so no lab poll or "waiting" state starts. In-thread Compare refreshes the thread instead.
  A `DEEP_RESEARCH_*` refusal goes through `reportSendError`/`reportRefusal` (chat's words) and the draft is kept.
- The guard checks EVERY model the surface will run: `useOrchestrationComposer(disabled, prompt, selectedModel, moreModels)` and `useDeepResearchSurfaceSend({ selectedModel, moreModels })` pass them to one `POST deep-research/surfaces/preflight`; the box names each weak model (`gate.weakModelName`) and warns when the sum of all runs passes the allowance. Pass a memoised array.
- Escalation fans the mode into every step as for other modes; the request id and the paid confirmation sit once on the request.
- Notes: `docs/05-frontend/deep-research-surfaces.md`.

## Deep research writer role on the Smart Router tab (2026-12-17)

`DEEP_RESEARCH_WRITER` is one more section of the Assistant models tab (shared ModelPicker, Text need, any provider), with its texts in all 13 locales in `smart-router-admin-translations.ts`. The 17 `chat.deepResearch*` registry settings have their admin texts in `registry-setting-text/chat-deep-research.ts`.

- Registry setting text for research-service Deep research admission keys (`research.deepAdmission.*`) lives in `src/lib/i18n/locales/registry-setting-text/research-admission.ts` (13 locales, guarded by `registry-setting-text-guard.test.ts`). The page-count keys of both sizes are the discovery keys (`research.deepDiscovery.standardMaxPages` / `largeMaxPages`); the two admission page keys were removed (2026-12-17). The worker back-pressure keys (`research.deepWorker.loadPausePercent`, `loadWaitMs`, `bandwidthKbPerSecPerJob`, `perSiteConcurrency`, `perSiteDelayMs`) have their text in `research-worker.ts`, and the `KB/s` unit has its row in `registry-setting-unit-translations.ts`.

## The source catalogue section (2026-12-17)

`/research/platforms` ends with a "Source catalogue" section (`components/research/catalog/`, hooks `use-research-catalog*.ts`,
repository `research-catalog.repository.ts` on `/research/catalog/sources`). It is closed by default and fetches nothing until opened.
Its texts are NOT in the 13 big locale files: they live in `lib/i18n/locales/research-catalog/<locale>.ts` (one typed object per
language, a test checks the same keys everywhere). Add or change a text in all 13 files. Domains and codes are shown `dir="ltr"`.

## Deep research stop reasons and setting texts (2026-12-17)

- The stop reasons are mirrored in three places (`enums/deep-research.enum.ts`, `constants/deep-research.constants.ts`, `constants/research-warning.constants.ts`) plus a text per locale in `lib/i18n/locales/deep-research/`. `PAGE_CAP` ("it read as many pages as its size allows") is the newest; a new server stop reason touches all four.
- `registry-setting-text-guard.test.ts` reads every `*.settings.ts` of a service listed in its `SCOPES` row (`files`). A new settings file is added to that list and gets title and description in 13 locales (`registry-setting-text/research-deep.ts` holds the Deep research worker and discovery ones).

## The source catalogue section (2026-12-17)

`/research/platforms` ends with a "Source catalogue" section (`components/research/catalog/`, hooks `use-research-catalog*.ts`,
repository `research-catalog.repository.ts` on `/research/catalog/sources`). It is closed by default and fetches nothing until opened.
Its texts are NOT in the 13 big locale files: they live in `lib/i18n/locales/research-catalog/<locale>.ts` (one typed object per
language, a test checks the same keys everywhere). Add or change a text in all 13 files. Domains and codes are shown `dir="ltr"`.

## Deep research marketing page: two launch keys (2026-12-17; LAUNCHED 2026-12-18)

**Status: launched.** Key 1 (`DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED`) is now `true` and the page is in `lighthouserc.json`; the notes below describe how the two keys behave (key 2 is still read live, so the page 404s if the catalogue omits the fields). Tests: `app/__tests__/deep-research-launch-on.test.ts`.

- `/features/deep-research`, its teasers (home, features hub, pricing) and the pricing allowance line are built but
  INVISIBLE until BOTH keys are on, and they are checked per request in `lib/deep-research/deep-research-launch.ts`:
  1. the code key `DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED` in `constants/deep-research-marketing.constants.ts` (false). While false
     `content-registry.constants.ts` spreads in NO registry entry, so the page is in no sitemap, `llms.txt`, feed, footer or
     hreflang set;
  2. the plan catalogue carrying `deepResearchJobsPerMonth` (the auth service leaves it out while its public setting
     `deep_research.public` is off). Catalogue unreadable counts as off.
     Either off: the route answers 404 (`notFound()`), `DeepResearchTeaser` returns null, no number is drawn.
- Plan allowance and the price above it are never copy: `DeepResearchPlanLimits` and the pricing teaser read
  `deepResearchJobsPerMonth` and `deepResearchOveragePriceMicroUsd` from the catalogue (`utilities/deep-research-plan-facts.utility.ts`).
- At launch flip, in one change: the code key to true; add `http://localhost:3000/en/features/deep-research` to
  `lighthouserc.json` and run `node apps/claw-frontend/tools/lighthouse/build-pr-config.mjs`; add `/features/deep-research` to the expected lists in
  `content-registry.utility.test.ts` (the `sitemap-coverage` exemption ends on its own); add real screenshots (rule 66 item 5);
  re-verify every claim in `docs/02-business-product/flagship-features.md` section 19; native review of the 13 translations.
- `/how-we-read-the-web` is published now and is true today: only the reader's name, robots.txt, user links, the browser-like
  visits sentence and the removal address (`PUBLIC_CONTACT_EMAIL`). It says nothing about Deep research behaviour, so it needs no key.
  Claim-to-code table: `docs/qa-evidence/2026-12-17-deep-research-marketing.md`.
- Spec: `tests/e2e/deep-research-marketing.spec.ts` proves both states against a running stack.

## Deep research admin dashboard

`/research/deep-dashboard` (admin, read only) shows every user's Deep research jobs as metadata; the kill switch and daily cap are shown and linked to
`/research/governance`, never edited here. See docs/05-frontend/deep-research-dashboard.md. Texts live in `lib/i18n/locales/deep-research-dashboard/`.

## Deep research stop reasons and setting texts (2026-12-17)

- The stop reasons are mirrored in three places (`enums/deep-research.enum.ts`, `constants/deep-research.constants.ts`, `constants/research-warning.constants.ts`) plus a text per locale in `lib/i18n/locales/deep-research/`. `PAGE_CAP` ("it read as many pages as its size allows") is the newest; a new server stop reason touches all four.
- `registry-setting-text-guard.test.ts` reads every `*.settings.ts` of a service listed in its `SCOPES` row (`files`). A new settings file is added to that list and gets title and description in 13 locales (`registry-setting-text/research-deep.ts` holds the Deep research worker and discovery ones).

## The source catalogue section (2026-12-17)

`/research/platforms` ends with a "Source catalogue" section (`components/research/catalog/`, hooks `use-research-catalog*.ts`,
repository `research-catalog.repository.ts` on `/research/catalog/sources`). It is closed by default and fetches nothing until opened.
Its texts are NOT in the 13 big locale files: they live in `lib/i18n/locales/research-catalog/<locale>.ts` (one typed object per
language, a test checks the same keys everywhere). Add or change a text in all 13 files. Domains and codes are shown `dir="ltr"`.

## Deep research stop reasons and setting texts (2026-12-17)

- The stop reasons are mirrored in three places (`enums/deep-research.enum.ts`, `constants/deep-research.constants.ts`, `constants/research-warning.constants.ts`) plus a text per locale in `lib/i18n/locales/deep-research/`. `PAGE_CAP` ("it read as many pages as its size allows") is the newest; a new server stop reason touches all four.
- `registry-setting-text-guard.test.ts` reads every `*.settings.ts` of a service listed in its `SCOPES` row (`files`). A new settings file is added to that list and gets title and description in 13 locales (`registry-setting-text/research-deep.ts` holds the Deep research worker and discovery ones).

## The source catalogue section (2026-12-17)

`/research/platforms` ends with a "Source catalogue" section (`components/research/catalog/`, hooks `use-research-catalog*.ts`,
repository `research-catalog.repository.ts` on `/research/catalog/sources`). It is closed by default and fetches nothing until opened.
Its texts are NOT in the 13 big locale files: they live in `lib/i18n/locales/research-catalog/<locale>.ts` (one typed object per
language, a test checks the same keys everywhere). Add or change a text in all 13 files. Domains and codes are shown `dir="ltr"`.

The admin provider row's Try (`research-provider-try-panel.tsx`, hook `use-research-provider-row-actions.ts`) shows a "Try with" box once a try has run: empty means the server's safe sample for the row, typed text (a link, handle or search words, 300 characters at most) is sent as `{ sample }` to `POST .../try`. Texts `trySampleLabel` and `trySampleHint` in `research-provider-template-translations.ts`; the two new registry settings' texts are in `registry-setting-text/research-vendor.ts`. A result with no link (a transcript) shows no address line.

The admin settings page reads its per-setting text from `lib/i18n/locales/registry-setting-text/*.ts` (13 languages per key, `en` equal to the server's text); the research search key `research.search.creditRecheckMinutes` (how long an out-of-credit provider waits before one test call) is in `research.ts`.

- **Providers screen, finishing round (2026-12-18, slice `fin-provider-screens`):** the table shows per row: key stored or "needs a key",
  on/off (one-click `ResearchProviderEnableSwitch`, saves `{enabled}` at once; a row with no key cannot be switched on), out of credit,
  "Deep research only" or "Chat and Deep research", and cost per call (`formatCallCost`). `ResearchProviderVendorBar` filters by vendor and
  shows per vendor "key stored on X of Y" with a Set-key button (opens `ResearchVendorKeyDialog` on that vendor). The edit dialog has an
  **engine** select (only when the row's template has engines; the choice merges the engine's overlay into `publicConfig`, client side, see
  `applyEngine`) and the **mapping** as JSON under a folded Advanced; the save sends `publicConfig` only when it changed, and a refusal
  (`CONFIG_INVALID`) shows the fixed sentence `researchProviderTemplates.errors.configInvalid`. Duplicate asks for the engine and sends
  `engineId`. The old health "Test" button is gone: **Test** is the Try call (one fixed search, the sentence and the first three results;
  it does not update the row's validated status). `ResearchTemplatesDialog` (toolbar "Templates") lists templates, switches one off or on and
  edits it (`ResearchTemplateEditDialog`, config JSON folded); a template that is off is not offered in "Add from a template".
  The full list route is admin only (Q6); nothing but this screen reads it.

Deep research admin (2026-12-17): the switch has three states (`DeepResearchAvailability`); the hub is `/research/deep-settings`
(`components/research/deep/deep-research-admin-hub.tsx`, texts in `locales/deep-research-hub/`, all 13 files). An admin keeps the sidebar entry while Off
(`useDeepResearchEntry`). `/settings` has `DeepResearchSettingsCard`. `/admin/settings/[scope]` has `RegistrySettingsScopeNav`.

The Try panel shows a failed try's fixed sentence from the server's `reason` field (status and plain kind of refusal, never the vendor text); `errorMessage` is never rendered.

- **Providers screens show display names (2026-12-18):** a provider kind, status and vendor are read through `researchProviderKindName`, `researchProviderStatusName` and `researchVendorName` (`utilities/research-provider-admin.utility.ts`): product names (SerpAPI, Serpent, Apify) as written, other words from `researchProviderTemplates.kindNames/statusNames/vendorCustom` in 13 languages. Never print the enum code. A new server kind or status needs its key in `RESEARCH_PROVIDER_*_TEXT_KEYS` and a text per language; `research-provider-badge-translations.test.ts` fails otherwise.

- **Registry texts for the Deep research report settings.** `registry-setting-text/chat-deep-research.ts` holds all 13 languages for the plan-size words, smaller report words, slow-model speed and speed-cache settings.

## Deep research budget picker and per-job cap (ADR-311, 2026-12-18)

1. **One picker, three doors.** `DeepResearchBudgetPicker` is used by the page dialog (`DeepResearchConsentDialog`), the chat gate (`DeepResearchGateDialog`) and the "Buy Deep research" card (`DeepResearchBuyCard`, on /billing and /plan). Range and start value come from the server's `budget` terms (`budgetTermsOf`), cut at the credit the person has (`budgetChoiceOf`); nothing is typed into the page. No Deep research screen or user text shows the service fee as a number (2026-12-30): the sentence says a fee applies, `budgetTermsOf` neither needs nor keeps `marginBps`, and a job or eligibility answer may leave `caps.maxCostMicroUsd` out (only the admin plan view requires it). Guard: the budget-text block of `lib/i18n/__tests__/deep-research-chat-translations.test.ts`. Credit below the smallest budget is the existing no-credit refusal with the top-up link.
2. **The budget is also the price agreed to.** The gate's `confirm` sends `choice.budgetMicroUsd` as `confirmedPriceMicroUsd`; every sender (composer, suggestion, surface send, page form) adds `budgetMicroUsd` only when the box had terms, so an older server keeps the flat price.
3. **The billing card hands its pick to `/deep-research?budget=`** (a start value only, clamped); the hold happens at job start, so there is no orphan hold.
4. **No spending cap on a customer screen** (2026-12-30): plan cards, the marketing plan limits and the start form show no per-job cap and no cost estimate; no customer type carries one. The admin plan form keeps `deepResearchMaxCostPerJob` (dollars, sent as micro-USD).
5. New texts: `deepResearchJobs.budget.*`, `deepResearchJobs.refusal.budgetOutOfRange`, `deepResearchPlan.admin.maxCost*` and three registry setting texts, all in 13 languages.

## Archive results in chat (ADR-312)

A reply with `metadata.archiveResult` is rendered by `ArchiveResultNotice` from translated codes (`archive.*` in
`archive-translations.ts`, 13 locales), not from the stored text. A failed file generation shows
`fileFailureText(errorCode)` before the server message.

## A file answer is an ordinary reply with real files (ADR-315, 2026-12-22)

chat-service can answer a send with a finished file instead of a model run. The files are in `metadata.deliveredFileIds`,
read only through `readDeliveredFileIds` and shown by the normal attachment list; an archive reply keeps its own notice.
A Compare, Consensus, Escalation or Deep research send may return `fileAnswer: true`: the reply is already in the thread,
so refresh it and never show a "models are processing" toast or wait for a run.

## The generated-file card

1. Components `components/chat/file-*`; every text is in `locales/file-studio/<locale>.ts`, mounted at `chat.fileCard`.
2. The server's `errorMessage` is never shown. A new `FileErrorCode` needs its key in `file-failure.utility.ts`
   and a sentence per language (`file-card.utility.test.ts` fails otherwise). A refusal code also goes in
   `FILE_REFUSED_ERROR_CODES`, so no Retry is offered. A new `errorParams.reason` or engine note goes in
   `constants/file-reason.constants.ts`; one that is not there keeps the plain sentence of its code.
   `file-studio-readers.utility.test.ts` reads the services' reason enums and fails on one with neither a sentence nor
   a row in its list of codes the error sentence already covers.
3. Watching is bounded (`utilities/file-watch.utility.ts`): stream, then polling with backoff, then a
   "Check again" card. A download answered 410 shows the expired card.
4. A refused project lists its problems from `resultInfo.issues` (`fileProjectIssues`). A refusal whose `window` is
   `HOUR` is about failed jobs, not the files of the day, and offers no plan.
5. A new upload type needs its extension in `UPLOAD_MIME_BY_EXTENSION` (`constants/upload-mime.constants.ts`): an
   unlabelled file is stored as octet-stream and its text never reaches the model. A browser name file-service does
   not know goes in `UPLOAD_MIME_ALIASES`.

## Converted, deleted and sent files in a reply

1. `metadata.fileTransform` (`{ results }`, as file-service answers) shows `FileTransformNotice`: files, "Download all",
   what was not made and why, notes. `metadata.fileDelete` shows `FileDeleteCard`; `metadata.fileSend` shows
   `FileSendCard`. Each is read by a `read...` utility that returns null for a shape it does not know.
2. A delete or a send happens only on the user's click. The browser never holds the delete token, and rendering an old
   message calls no server.
3. After the final send click an answer without a known code is `DELIVERY_UNCERTAIN`, never a plain failure: the file
   may have arrived.
4. The reply text stays above converted and generated files (`readFileReplyText`): it carries notes such as "I used
   report.docx from earlier" that are nowhere else. It is plain text, never Markdown, because it holds file names. Only
   the delete, send, limit and archive cards replace it, in the reader's language.
5. A picture, player or archive the chat hands back is drawn in `DeliveredFileFrame` (name and Download); pass
   `isDelivered` to `MessageAttachments`. The same file attached by the user has neither.
6. When a delete or send card is answered, focus moves to its outcome (`focus-when-shown.utility.ts`).
7. Red text on the grey bubble needs `dark:text-red-400`, and a failure card is `bg-card`: `text-destructive` on
   `bg-destructive/5` there is below 4.5:1 in both themes.
8. Plan form: a blank files-per-day field means "platform default" and is left out of the request, or sent as `DEFAULT` when
   the plan had its own cap; "Unlimited" is null.
9. A reply the platform wrote itself carries the provider `CLAW` (model `file-turn`) or `FILE_GENERATION` (model `auto`),
   the `InternalProvider` enum. A reader never sees those names: `describeAnsweringModel`, `describeExportedModel` and
   `internalProviderLabel` (`message-model-label.utility.ts`) turn them into "File tools" (`chat.fileCard.toolsBadge`, 13
   languages; exports keep the English word), and a reply that names nothing gets no badge. Used by the message badge, the
   provenance and why-this-model panels, the thread header (`ChatThreadRoutingMeta`), the thread list preview, Markdown
   export, the public share view and the admin per-user usage table. A new place that prints a provider and a model goes
   through it. Not mapped here: the credit-ledger model column (no provider on the row) and snapshots a service wrote.
10. A card's Download and Open buttons are named `fileActionName(label, filename)`: the visible word first, then the file
    name (WCAG 2.5.3 Label in Name), in every language.
11. The Files page refuses an oversize or empty file with the composer's translated sentence (`describeRefusedFileSentence`),
    never an English string.
12. Doubtful cells are named only in the reply text. The card no longer reads `ocr.numbersToCheck` (there is no
    `chat.fileCard.ocr.checkNumbers`); an old stored card that still has the field shows nothing extra.
13. A file turn reports stages `file-turn:<step>` (`FILE_TURN_STAGE_PREFIX`). Once one exists the live work log drops the research
    planner's PLANNED line ("I can answer directly"), and so does the stored log of a platform-written reply
    (`hasFileTurnStage`, `withoutPlannerLine`).
14. The display font (Archivo, `editorialDisplay`) has its own metric-matched stand-in: `adjustFontFallback: false`,
    `fallback: ['ArchivoFallback']`, three weighted `@font-face` rules over `local('Arial Bold')` in
    `styles/display-font-fallback.css` (size-adjust 95.3 / 98.7 / 103.7 %). next/font's own stand-in was `local("Arial")` with
    no weight, 8.8 % narrower than Archivo 800, and the title of `/features/files-from-chat` gained a line when the font
    arrived (CLS 0.206 at 412 px). Page titles are boxed in `em`, not `ch` (`ch` is the width of "0" in whichever font is on
    screen). Where Arial is absent (Android) the stand-in does not apply; the title can still move one line.
15. The message details (`message-provenance.tsx`) show an agent run's whole-request tokens (2026-12-23). The message's own
    `inputTokens`/`outputTokens` are the LAST model call's (what the model's window held); a run of more than one step also
    stores `metadata.runtimeV2.runTotals` (`steps`, `inputTokens`, `outputTokens`). `readAgentRunTotals`
    (`utilities/agent-run-totals.utility.ts`) validates it (clean counts, 2 or more steps, else null) and `MessageTokenRows`
    draws the rows: whole-request input and output, the step count, the old numbers relabelled "last step", and one plain
    sentence that each step sends the conversation again (`chat.provenanceRun*`, `chat.provenanceLastStep*`, 13 locales). A
    message with no totals (old, one-step, ordinary chat) keeps the two plain rows. The "Estimated cost" row still uses the
    last step's counts. Tests: `message-token-rows.test.tsx`, `message-provenance-run-totals.test.tsx` (Arabic digits),
    `agent-run-totals.utility.test.ts`.

## The video card in chat, and the Video in chat launch key (2026-12-24)

A refused Start or retry is read from `ApiClientError.code` (`readVideoProjectActionFailure`): `apiClient` never throws
the axios error, so reading that showed one general line for no credit, an expired price and a running video.

1. **One card, every chat surface.** A message whose stored `mediaGenerations` has `{kind: 'videoProject', id}` renders
   `VideoProjectBubble` through `MediaGenerationCards` (normal chat, Compare, threads, labs: the same path as the image
   and audio cards). The card (`components/video-project/*`) is data-driven by one hook, `useVideoProject`
   (`useVideoProjectQuery` + `useVideoProjectActions` + `useAuthenticatedVideo`); the project is read by id, so a reload shows
   the same state.
2. **Contract: `.clawai-lab/research/provider-tools/VIDEO-API.md`.** Routes are in `VIDEO_PROJECT_API_PATHS`; the one reader of
   the answer is `toVideoProjectRead` (`utilities/video-project-wire.utility.ts`): case-insensitive words, an unknown status
   reads as failed (never a made-up running state), price 0 or null reads "Included in your plan", the video is
   `/api/v1/files/download/<videoFileId>`, captions are `/api/v1/video-projects/:id/captions`. The view has no refund
   field yet: the refund line shows only when the server sends `refund`.
3. **Bounded polling.** Read again every 3 s only while `queued` or `running`, at most 600 reads, none after a failed read
   (the card says "status unknown"); constants in `video-project.constants.ts` with `invariant(ui)`. Start, Stop, Retry and
   Retry-one-shot write the answer into the cache; nothing is retried by itself (Start spends money). Retry makes a NEW draft
   with its own id: `useVideoProject` follows it.
4. **Above $1 the card asks first** (`price`, Start). Amounts are LTR-isolated (`formatVideoProjectAmount`) so Arabic and
   Persian keep the digits in order. All text is the `videoProject` namespace, 13 locales, one spec checks keys and placeholders.
5. **One launch key: `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED`** (`constants/video-in-chat-marketing.constants.ts`, true since
   2026-12-24). It gates the public page `/features/video-in-chat`, its content-registry entry (so sitemap, llms.txt, footer,
   feed and hreflang), the teaser on the features hub and pricing (`VideoInChatTeaser`), the plan-card line (`PlanVideoLine`)
   and the pricing FAQ question `video-cost`. The billing notes (`VideoCreditNotice`: media is paid from credit, the service
   fee is included, the provider's own tools are charged per use) are NOT gated: those are true without the page. The page's
   videos are the product's own output (`public/marketing/videos/video-in-chat-*`), each with its spoken words written out;
   its two screenshots are element shots of the real video card (`public/marketing/video-in-chat/`).
6. **The admin media settings need no new screen.** `/admin/settings/media` is the generic registry scope page
   (`media: '/admin/media/tunable-settings'` in `REGISTRY_SETTINGS_API_BASES`); the permission is the same as every scope
   (`ADMIN_SYSTEM_VIEW` to read, `ADMIN_SETTINGS_MANAGE` to write). A model-valued setting uses `RegistrySettingModelField`
   (ModelPicker); the media scope has none. Texts: `registry-setting-text/media.ts`; vendor-tool chat settings are in
   `registry-setting-text/chat.ts`.
7. **Start refusals have their own line** (2026-12-24). A refused Start answers `VIDEO_QUOTE_EXPIRED`, `VIDEO_NO_CREDIT` or
   `VIDEO_ALREADY_RUNNING`; `readVideoProjectActionFailure` maps the server `code` to `VideoProjectActionFailure` and the card
   shows `videoProject.actionFailures.<reason>` (13 languages); any other failure shows the generic line. The failure and
   refund hints promise no money fact the view cannot prove: a refund line appears only when the server sends `refund`.
8. **A provider's own sources use the existing sources badge** (2026-12-24). `metadata.vendorTools.sources` (chat-service's
   sanitised list) is read by `readVendorToolTranscript` into the `ResearchTranscriptPanel` shape, in `MessageBubble` (every
   chat surface that shows a message) and in `CompareResultCard` (each Compare lane, from its stored message). Only http and
   https links are kept, each address once, and the panel draws any other address as text; no pages-read or count claim is made.
   Our own research transcript wins when both exist. Tests: `vendor-tool-sources.utility.test.ts`,
   `compare-result-card-media.test.tsx`, `research-transcript-panel.test.tsx`.
9. A plan's description is one English sentence in the database. `localizePlanDescription` translates the shipped sentences
   (`constants/plan-description-translations.constants.ts`); an admin's own text is shown as written with `dir="auto"`.
   Used by `plan-tier-card.tsx` (pricing) and `billing-plan-card.tsx` (billing).
10. No public picture of the dashboard: it is an admin screen. Retake rules: `public/marketing/app/README.md`.

- The Highlight judge list is asked in parts of 200: a failed part is retried once and then left
  out, the error shows only when no part answered, and a model without an answer is never offered.
  A partly checked list says so, with a Retry button.
  The admin Plans page shows the price change mail status (`PriceNoticeCard`). It names no money limit.

- A new registry setting or unit needs its 13-language text in `src/lib/i18n/locales/registry-setting-*`;
  `registry-setting-text-guard.test.ts` fails without it, and a backend-only push does not run it.

## Settings labels of the price change email (2026-12-25)

The 13-language titles and descriptions of `auth.billing.priceChangeNotice.*` live in
`src/lib/i18n/locales/registry-setting-text/auth-price-notice.ts`, checked by the registry setting text guard.
It also covers the three retry settings (`maxRefusalsInRow`, `retryBaseHours`, `retryMaxHours`).

- `/admin/settings/connector` is the generic registry page for connector-service settings (scope `connector`).
- Highlight link check: `probeSource` waits `HIGHLIGHT_PROBE_REQUEST_TIMEOUT_MS` (200 s), not the client default; an error with no code shows `highlights.errors.checkNotFinished`, never "check the link".

- **Credit top-up note (2026-12-25):** `billing.credit.faceValueNote` takes no placeholder: the dialog shows it
  before a package is picked, so it never names a price. `credit-face-value-note.test.ts` holds all 13 languages to it.

- **Admin Refunds cards (2026-12-25):** both cards take the app `locale` and pass it to `formatMinorAmount` and the
  captured date, so Arabic and German admins never read English dates or money.

## Files-from-chat limits

The "Not available" card of `/features/files-from-chat` states what the Office edit engine cannot do
(`claw-convert-worker/src/engines/office-edit`): no formatting change, and how a deleted workbook row behaves
and when the edit is refused. Change the engine, change the 13 language files with it.

## No checkout while the subscription is unread

On `/billing`, `useBillingPage` returns `isCheckoutBlocked` (subscription loading or failed). The plan buttons are
disabled and `selectPlan` and `confirmPlanSelection` do nothing: an unread subscription is not "no subscription".
payment-service also refuses a second purchase (`SUBSCRIPTION_ALREADY_ACTIVE`), which is what covers
`/billing/checkout`.

## The current-plan card for a plan without a subscription

`SubscriptionSummaryCard` with no subscription and an assigned plan shows why there is nothing to pay
(`billing.summary.assignedDescription`) and the plan's limits (`PlanLimits`, from entitlements). Never leave it at the
name: the card is stretched beside the usage card, so a bare header reads as a broken page.

## One answer body for every chat surface (ADR-349)

Draw a chat answer with `AnswerBody`, other model text with `AnswerText` (`components/chat/answer-body/`). Never
import `@/lib/markdown` in a chat component. Read what an answer shows from metadata only in
`utilities/answer-body.utility.ts`. A new result card goes into `answer-renderer-parity.test.ts`. Pass the stored
message as `message=`, or the answer has no picture cards (ADR-359).

## Maths and stopped answers in chat (2026-12-31)

- `MarkdownRenderer` draws `$x$`, `$$x$$`, `\(x\)` and `\[x\]` with KaTeX. `prepareMarkdownMath` keeps prices
  ("$5 and $10"), code and URLs as written. KaTeX is imported only by `lib/markdown/math-plugins.ts`, loaded on
  demand (rules/47), and runs after `rehype-sanitize` with `trust: false`. `$$x$$` alone on a line is drawn as a block.
- `PublicMarkdownRenderer` draws maths only when given `mathPlugins`: the public chat share passes them on the server,
  the shared research report loads them on demand. `preparePublicMath` caps the dollars drawn per message.
- The effort list, row and composer chip show `shownEffortOf`: the level the server says it sends (`applied` /
  `defaultLevel` of effort-options). A pick the model lacks is kept and the level really sent is ticked.
- A thread keeps waiting until the newest message is answered (`isReplyToEarlierTurn`), and `PwaManager` sits above
  `--rail-obstacle-clearance` at every width so it never covers the composer.
- A plan or credit refusal of the Deep research suggestion card is shown on the card (`ChatLimitNoticeCard`).
- `metadata.answerStopped` (chat answers and Compare lanes) draws `AnswerStoppedLine`. Lab answers do not carry it yet.

## A fallback starts the live text over (2026-12-31)

`use-chat-stream.ts` clears the live content, reasoning and lane buffers on `FALLBACK_ATTEMPT`, as it does on
`SEARCH_CONTINUATION`. Without it the next model's words were glued onto the failed one's. Spec: `use-chat-stream.test.ts`.

## Billing says what it knows (2026-12-31)

- **`PlanChangeDialog`**: a first purchase shows the price, period and charge notice (`PlanCheckoutPrice`). A subscriber
  sees the quote; with `isQuoteRequired` and no quote, Confirm is off and the error is in the dialog.
- **`usePlanChange`** drops the old quote when another is asked for and ignores a late answer, so plan A's quote can
  never be confirmed for plan B.
- **`/billing/return`** says "confirmed" only for status `COMPLETED`. Any other 200 is `PENDING`; a failure says to check
  Billing before paying again, never "could not start checkout".
- **My plan models**: `summarizeModelAccess` reads the access mode, classes and hidden models. An empty list alone never
  means "all models".
- **Refused creates** pass `{ translate: t }` to `showToast.apiError`; without it the server's English is shown.
- **Deep research suggestion card** is not rendered when the server says the feature is not offered.
