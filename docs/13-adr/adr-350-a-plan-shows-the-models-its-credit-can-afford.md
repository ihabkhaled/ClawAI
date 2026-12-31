# ADR-350: A plan shows the models its monthly model credit can afford

- Status: Accepted, shipped switched off
- Date: 2026-12-30
- Asked by: the owner ("a weak plan must not include expensive models", then a dynamic calculation)

## Context

Plans were limited by cost class only: Free and Starter stop at STANDARD, Plus at PREMIUM, the others reach every
class ([ADR-199](adr-199-aggregator-models-are-priced-and-low-plans-stop-at-standard.md)). Plan names or price thresholds would need a code or data change whenever a
price moved.

## Decision

1. A plan shows a model only if its model credit for the period buys at least N tokens of it at the blended price.
   Credit is the subscriber's own price version times its credit share. A plan with no credit is judged by its monthly
   provider cost ceiling; no ceiling means no limit.
2. Settings (auth, group Billing): `auth.billing.modelAffordability.enabled` (off), `.tokens` (1,000,000),
   `.inputShareBps` (7500) and `.periodDays` (30). The 75/25 mix is an assumption: real usage was not available when
   this was built.
3. The highest priced plan on sale shows every model, so no model disappears from all plans.
4. An administrator can force a model or a cost class to show or hide per plan
   (`plans.affordability_show` / `affordability_hide`). Order: model hide, model show, class hide, class show, top
   plan, budget.
5. Computed on read, never stored. auth puts the hidden keys in the entitlements answer (`hiddenModels`); the shared
   access check refuses them, runtime admission refuses them, and chat sends them to routing as `deniedModels`.
6. Admin page `/admin/plans/model-affordability` previews any numbers before they are saved and shows each hidden
   model with what the credit buys.

## Consequences

- Turning it on can take models from current subscribers. Read the preview per plan first.
- Models priced per picture, second or character are not covered; class rules still apply to them.
- The rule limits which models a plan reaches, not what a request costs: credit holds are unchanged. A model with
  no token price is not hidden by the credit rule; a model forced off by name stays hidden (switch on). An unread price
  list hid nothing at first; the amendment below closes that.
- Deploy auth, routing and chat together. An older consumer ignores `hiddenModels`.

- An override is a cost class or `PROVIDER/model`; anything else is refused. A hidden model is also hidden under
  every media adapter name of its connector (`IMAGE_*`, `VIDEO_*`, `AUDIO_*`). One unreadable price row hides
  only that model.

## Alternatives

- Plan names or price thresholds: both replaced by the owner.
- Storing each plan's list: goes stale with every price change.

## Amendment, 2026-12-30: credit the user bought counts too

Asked by the owner: a Starter user with about $2.80 of plan credit does not see a model at $8 in and $40 out; after
buying $40 of credit it appears and works, and it hides again when that credit is spent.

**Before:** bought credit was not counted, and an unread price list hid nothing. Listing and sending already shared one
check, so they already agreed.

1. **Usable credit** = the plan's monthly credit exactly as above + the user's unspent bought credit. Unspent means the
   purchased bucket minus open holds (`boughtCreditMicroUsd`). Bought credit is a balance, so the period does not scale
   it. The plan part stays the monthly allotment and not what is left of it: otherwise models would disappear during
   every month for users who bought nothing.
2. **Bought credit also opens single models outside a cost-class plan.** Starter's classes stop at STANDARD, so counting
   credit alone would never show an ULTRA model. When usable credit buys N tokens of a priced model outside the classes,
   its key is on `creditUnlockedModels`. Those classes keep models a plan cannot pay for off it; here the user pays.
   It needs bought credit above 0 and the switch on, and holds for every plan, Free included.
3. **Never widened:** a model or class an administrator forced off, `ALLOW_LIST` and `DENY_ALL` plans, and a per-model
   row that is switched off.
4. **AUTO does not spend it.** Routing offers an unlocked model only when the user picked it by name.
5. **Fails closed.** An unreadable wallet, or credit charging switched off, counts as $0 bought. A price list that was
   never read hides every model (`hiddenModels: ['*']`) from a plan the prices would decide; the highest priced plan,
   plans with no money limit and administrators are unaffected. A price row with an unreadable price hides that model.
   A failed refresh still answers from the last good list.
6. **Nothing is cached** in auth, so spending below the line hides the model on the next request. The web app reads
   access again after a top-up; without one it can be up to 60 seconds behind, and the server refuses meanwhile.

Bought credit needed at the shipped numbers for a model at $8 in, $40 out ($16 per million blended), using the seeded
plans: Free $15.70, Starter $13.20, Plus $10.00, Pro $6.00, Team, Scale and Unlimited $0.

Deploy auth, routing, chat, live, threads and workspace together. An older consumer ignores `creditUnlockedModels`
(the model stays shut there) and does not understand `*`.

Rejected: comparing with the remaining plan grant (point 1); adding the whole class once the user has credit, which
would also show models that credit cannot pay for.

## Amendment, 2026-12-30: an opened model needs a wallet hold (security review)

Before this shipped, a review found that an opened model could be reached where bought credit never pays.

1. The shared access check (`isModelAllowedForUsage`, `isCostClassOpen`) ignores `creditUnlockedModels` unless the
   caller passes `honourBoughtCredit: true`. Only calls that take the user's wallet hold pass it: a chat send, the
   model picker, lab, judge and compare picks, a user-paid Highlight pick and Threads start checks. A platform-paid
   Highlight pick does not. live-service's pick admission does not either, because it cannot tell who pays: a paid
   Highlight job therefore cannot choose a model only bought credit opens.
2. Nothing is opened on a provider that is exempt from credit holds or not metered by connector policy.
3. routing honours it only for the model the user picked by hand (`MANUAL_MODEL`): never for a fallback or a
   choice routing made.

## Amendment, 2026-12-31: "opened by bought credit" covers every model it opens

Tests for every plan found that bought credit opens a model in two ways, and only one was marked. A model **outside**
the plan's classes was on `creditUnlockedModels`. A model the classes (or an allow-all or allow-list plan) already
include, hidden only because the plan's own credit could not afford it, simply left `hiddenModels`. So AUTO, the
runtime agent, the automatic critic, the Deep research fallback writer and a platform-paid Highlight pick could use it.

1. `creditUnlockedModels` now lists every model that is open only because of bought credit, in every access mode.
2. Such a model is refused wherever the platform chooses: the shared access check without `honourBoughtCredit`, the
   routing plan gate (fallbacks and every non-manual decision), router candidates, `mayPlatformReviewWith`, a routed
   agent run and the fallback writer. A model the user names keeps working.
3. A provider whose calls never charge the wallet shows no model again through bought credit (point 2 of the security
   review now holds for both ways).
4. The picker marks such a model as not covered by the plan allowance.

Still as decided on 30 December: outside the classes, any bought credit above 0 opens a model the plan credit plus
that credit can buy N tokens of. So on a class plan, a model outside the classes that the plan credit alone would
afford opens with a very small top-up. (Replaced by the next amendment.)

## Amendment, 2026-12-31: outside the classes, bought credit must be enough alone

Asked by the owner: a tiny top-up must not open a higher-class model.

1. A model **outside** a cost-class plan's classes opens only when the unspent bought credit, without the plan's own
   credit, buys `auth.billing.modelAffordability.tokens` tokens of it (1,000,000 as seeded). This replaces "usable
   credit" in point 2 of the first amendment, and applies to both ways of opening a model.
2. A model **inside** the classes (and every model of an allow-all or allow-list plan) still counts the plan's credit
   and the bought credit together.
3. At the shipped numbers a $16 per million model outside the classes needs $16.00 bought on every cost-class plan;
   the smaller amounts per plan listed above now apply only inside the classes.
4. Computed in auth on every read, so entitlements, runtime admission and the chat send gate enforce the same answer.

## Amendment, 2026-12-31: hidden means not listed, and a half pick is refused

Tests for every user type found two gaps.

1. A send naming a model without its provider (body, or a thread that pins only a model) passed the gate, and
   routing then guessed the provider and ran it. `assertCanSendMessage` now refuses it (`MODEL_NOT_EXPOSED`) for
   everyone but an administrator.
2. The pickers showed a hidden model locked. `model-access` now answers `hidden: true` for it and the chat and judge
   pickers leave it out. A model shut only by cost class stays listed and locked.

## Amendment, 2026-12-31: every automatic pick is checked, pictures and files included

Three places chose or accepted a model without the shared check: `retry-alternate` in image-service took any model in its
body, routing let picture routes pass its plan gate, and chat-service took file writers from the admin's list as they came.

1. A model the user names is checked where it is used, with bought credit honoured. A model the platform picks (routing,
   an image fallback, a file writer, a follow-up moved to a picture model) is checked without it.
2. A picture is never replaced by a chat answer: with no allowed picture model the turn is refused.
3. The switch, the threshold and how credit is counted are unchanged.
4. A lookup that fails never opens a default: the picture tool a chat model calls tries its default models only when the
   plan check passes each one, and a plain picture retry checks the job's model again.
5. One picture model has several names (`GEMINI`, `IMAGE_GEMINI`). A plan row that refuses it under any of them refuses it
   under all (`isModelRefusedByPlanRow`), in image-service and at chat's gate.

## Amendment, 2027-01-01: a model switched off on the plan is refused everywhere

auth-service left `isAllowed: false` rows out of the entitlements. On a cost-class plan a missing row means "allowed by its
class", so no gate ever saw the switch: AUTO, picture routes, file writers and a hand pick could all use the model.

1. auth-service puts every switched-off model on `hiddenModels`, under each provider name, for cost-class and allow-list
   plans. Every gate already refuses that list, bought credit never opens it, and the pickers leave the model out.
2. The rows are not put back on `allowedModels`: older clients read an empty list of allowed rows there as "every model".
3. chat-service adds the rows that are not for primary use to `deniedModels` for routing (`planRefusedRows`), so an
   automatic pick refuses exactly what the send gate refuses. A model kept only as a fallback is therefore not used by
   automatic routing either: no separate fallback right exists on the event, and the strict reading is the safe one.
4. This is not the price rule: it holds while `auth.billing.modelAffordability.enabled` is off.
