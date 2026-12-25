# Product-feature access in the web app (ADR-242)

Live & Videos, Highlight Studio and Thread creation can be switched off per plan (HIDDEN, or LOCKED with an
upgrade offer) and per role. The web app only shapes the interface; every service decides again on each request.

## Limit notice with bought credit (2026-12-25)

With `boughtCreditContinues` in the quota the standing token limit notice is not shown: the send goes through and
bought credit pays.

## One hook

`hooks/feature-access/use-feature-access.ts` (`useFeatureAccess(feature)`) combines:

- the role permission (`PRODUCT_FEATURE_PERMISSION`) from entitlements, or the signed-in profile while they load;
- the plan state from `GET /auth/me/entitlements` (`featureAccess`; missing reads as HIDDEN);
- the platform switch: `GET /live/config` (`featureAvailable`), `GET /highlights/config`; Threads has none.

The rule is the shared `resolveFeatureAccess`; `utilities/feature-access.utility.ts` adds two states of its own.

| Status  | When                                            | Navigation | New-work buttons                       |
| ------- | ----------------------------------------------- | ---------- | -------------------------------------- |
| LOADING | entitlements or a platform config still loading | not drawn  | not drawn                              |
| ALLOWED | the rule allows (administrators, platform open) | listed     | drawn                                  |
| LOCKED  | plan LOCKED                                     | lock mark  | replaced by an upgrade offer           |
| HIDDEN  | role denial, plan HIDDEN or platform closed     | not drawn  | not drawn                              |
| UNKNOWN | access could not be checked (503)               | listed     | drawn; the server answers with a retry |

The locked offer is one component, `components/feature-access/plan-locked-offer.tsx`: `FeatureGateNotice` uses it
here, and the route gate uses it for a page only the plan lacks, with the shorter reason sentence.

A page that says it is not available links back to the account's home: the dashboard with `VIEW_DASHBOARD`,
otherwise Chat (`useHomeDestination`, [routing and pages](routing-and-pages.md#route-permission-gate)).

Content already made stays manageable. `/live` and `/highlights` have no route permission: a hidden page with
history or jobs shows them (open, download, delete, unpublish, disconnect); a hidden page with nothing says it is
not available. `/usage` links back to hidden pages that still hold content.

## Browser tests

`apps/claw-frontend/tests/e2e/feature-access.spec.ts` and `admin-feature-screens.spec.ts` drive every state above
on the local stack with throw-away accounts, with axe checks. How to run them:
[`docs/09-testing/e2e-testing-guide.md`](../09-testing/e2e-testing-guide.md).

## Where it applies

- Sidebar and mobile drawer: `SidebarItem.feature` + `applyFeatureAccess`; a locked entry carries a lock.
- Live: start form, summary, "Enhance". History, export and delete stay.
- Highlights: new job, resume, upload, retry, visibility, YouTube connect. Job pages, downloads, edits, delete,
  cancel and disconnect stay.
- Threads: "Create a Thread", "Turn into public Thread" (lock opens the upgrade dialog), retry and one-click
  remedies, editing (a new version), formatting, applying a reader suggestion. The list, publishing an approved
  draft, unpublish, delete, export and declining a suggestion stay. The Threads and Board entries are never gated,
  nor is any public Thread page. (The Threads entry is the owner's list, not a creation page, so it stays.)
- Tours: creation tours and steps are dropped when creation is not allowed.
- Plan cards (`/plan`, pricing): one line per feature the plan does not hide, plus the Thread allowance
  (`maxThreadGenerationsPerMonth`, `maxThreadGenerationsLifetime`). `/usage` shows the three meters.

- Deep research line (`PlanDeepResearchLine`, `deepResearchPlan.line.*`): billing plan cards and the public pricing card
  draw "jobs a month: N", "N, then $X each" (price only when the catalogue serves `deepResearchOveragePriceMicroUsd`)
  or "Unlimited deep research"; nothing for 0 or when the catalogue omits the count, which auth does until the
  `deep_research.public` setting is on. Never a literal number.

## Admin

- `/admin/plans` editor: the three states, both Thread allowances, and the Deep research jobs a month and job size
  (`PlanDeepResearchFields`; a new plan starts at 0 and Standard).
- `/admin/live` and `/admin/highlights`: "Access by plan" (saves one plan through `PATCH /admin/plans/:id`
  `featureAccess`; needs `ADMIN_PLANS_MANAGE`), read-only "Access by role" (needs `ADMIN_PERMISSIONS_MANAGE`) and
  a per-user usage lookup. Without those permissions the section explains instead of failing.
- Live policy: per-plan longest recorded video and concurrent sessions (blank = platform-wide, key left out),
  server-pull platforms one by one, vision billing, Twitch client id, context-card budgets. A save sends
  `baseVersion`; a 409 keeps the edits and offers to load the latest version.
- Highlight policy: Free daily budget and probes per day are optional, shown as server defaults, and written only
  when typed (an older server rejects the keys).
- YouTube app: configured state, what is missing, setup steps, redirect URI with copy, write-only secret, switch.
  The redirect URI is never sent.
- The admin navigation group stays while any child is allowed, and links to the first one.
- Users: one role picker (built-in and assignable custom roles, by `roleId`) on create, edit and the table. A change
  warns that it signs the user out; without the role list the edit pickers are disabled, so a custom role is never
  silently replaced by USER. Roles: "Product features" group and "Copy from User".

## Chat

- Privacy-first is offered only while `GET /chat-messages/model-access/local` says `privacyFirstAvailable` (a form
  already holding it still shows it).
- A LOCAL_ONLY or PRIVACY_FIRST thread's Compare, judge and critic offer only that endpoint's local models.
- Local models are now asked about in `POST /chat-messages/model-access`, so a plan-refused local pick is dimmed.
- Model costs: the long-prompt tier (threshold, input, cached, output) is editable; all empty removes it.

## Copy

Every new sentence is in `lib/i18n/locales/feature-access/<locale>.ts`, typed by `FeatureAccessTranslation`.

## The plan's monthly usage limit on screen (REQ-QUOTA-001, 2026-12-24)

Not a feature gate: a used-up allowance. `PROVIDER_COST_BUDGET_EXCEEDED`, or `quota.providerCostReached` in the entitlements,
shows the chat limit card `PLAN_USAGE` (`chat.limits.planUsage*`) with "See plans", also on opening a thread; toasts use
`chat.errors.planUsageLimitReached`; Highlight screens and a translation job show the same sentence.

**Buying credit (2026-12-25).** Bought credit continues past the limit
([plan allowances](../business/plan-allowances.md#bought-credit-continues-past-the-money-limit-owner-decision-2026-12-24))
only while credit is charged for the user, so only then may a screen offer it. `useCreditContinuesPastLimit` reads
`meteringEnabled` from the wallet snapshot (auth sets it per user, pilot accounts included; an administrator never counts).
Off, loading or failed all mean off.

| Screen                                  | While charging is on                                                |
| --------------------------------------- | ------------------------------------------------------------------- |
| Chat limit card                         | `planUsageBodyCredit`, "Add credit" (`/plan?topup=open`), See plans |
| Paused Highlight job                    | `planUsageBodyCredit`, "Add credit", See plans                      |
| Picture and audio cards                 | `planUsageLimitReachedCredit`                                       |
| Toasts, video cards, attachments, other | unchanged text (no credit sentence)                                 |

**The reset day (2026-12-25).** A paid plan's month runs from the payment, not the 1st
([paid months](../business/plan-allowances.md#paid-months-credit-counts-from-the-payment-day-req-plan-credit-003-2026-12-25)).
The chat limit card and a paused Highlight job show "It resets on {date}" from the wallet's `grantResetsAt`
(`planLimitBody`); with no wallet, an unreadable date or a date already past they say "when your next plan month
starts". The other screens that use `planUsageBody` show that sentence without a date. Token windows stay on the calendar.

A voice recording refused for this limit shows the limit sentence on its attachment: the row holds only file-service's
English sentence, which `EXTRACTION_ERROR_KEY_BY_SENTENCE` maps (a test reads the sentence from file-service's source).

No screen of a user shows a cost, an amount or the ceiling. The admin usage dialog shows this month's platform cost beside the plan ceiling.

The credit card's line (`formatGrantReset`): a reset day in the past (the grace days) is never shown, the
line says new credit comes with the next payment. When no reset comes before the subscription's
`currentPeriodEnd` (the last paid month, so every month of a monthly purchase) it says the plan ends on that
day. A row still auto-collected by a gateway cannot be told apart: the API sends no field for that. The
"end now" confirmation says the plan credit left over is lost and bought credit stays, and the pricing FAQ
separates token windows (calendar month) from the plan month.

## A plan without a subscription (2026-12-25)

An administrator can give a plan with no payment subscription. `/billing` reads it from the entitlements
(`resolveAssignedPlan`), names it on the summary card, marks it current in the plan grid and offers no cancel or
buy action for it.

## Plan price shares on the admin screens (2026-12-25)

- The plan form types the credit share and the money-limit share as **percentages**; the request still carries basis points
  (`paygCreditPercentBps`, `costLimitPercentBps`), and the two together may not exceed 100%.
- The limit-share field appears only when the loaded plan carries `costLimitPercentBps`. Without it the field is neither shown
  nor sent, so a new plan gets it on its first edit.
- A preview under the fields shows credit and limit per month and what is kept at full use for monthly and yearly payment, from
  the plan's active price versions, with a warning when that goes below zero or nothing bounds the spend.
- The admin user plan dialog shows price version, monthly credit and monthly money limit when the overview carries
  `terms: { priceVersion, monthlyCreditMicroUsd, monthlyCostLimitMicroUsd }`; otherwise nothing.
- The money limit is admin-only. No public page or customer text shows it.

## Credit on the customer's own plan card

On /billing the card of the plan the customer is on shows the credit in force,
`planTerms.monthlyCreditMicroUsd` from `/auth/me/entitlements`, not what the active price would give.
When `planTerms` is null or absent the card shows no credit amount. Every other card uses the active price.
`planTerms`, the admin `terms` and `costLimitPercentBps` are validated in
`utilities/plan-terms.utility.ts`; the money limit is never part of `planTerms`.

## What the token numbers on a plan card mean (2026-12-25)

`PlanUsageNote` (billing plan cards, pricing and home cards) says that the token numbers are an upper bound and that the
monthly usage limit applies too, whichever is reached first. It names no amount: only administrators see the limit's
amount, and the plan catalogue does not publish it.
A failed attachment whose `extractionError` is `PLAN_TRIAL_EXPIRED` shows the translated trial-over line.

The credit purchase dialog warns an account whose free trial has ended (`billing.credit.trialEnded`). It warns and does
not refuse: the price route has no user, and the warning needs only the plan the page already reads.
The billing page's spend list names surface `RESEARCH` "Web search and page reading"
(`billing.credit.surface.RESEARCH`, 13 languages): searches paid from bought credit past the monthly limit.
