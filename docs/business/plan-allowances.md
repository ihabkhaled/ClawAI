> **AMENDED 2026-10-31 (ADR-209, owner order).** The monthly connector credit is
> now **50% of the plan price on every paid plan** (`paygCreditPercentBps` = 5000;
> it was 30% on Starter and Plus, 25% on Pro, Team, Scale and Unlimited). The
> credit is therefore **no longer equal** to the cost ceiling in the tables
> below: see "Monthly connector credit at 50%" right after the first table. Free
> is unchanged (`3000` bps of a $0 price is still $0).
>
> **AMENDED 2026-08-29 (ADR-078 amendment).** The connector-credit allowance is
> no longer an absolute per-plan figure. It is
> `monthlyPrice × Plan.paygCreditPercentBps / 10000` — a share of what the user
> actually pays. Seeded rates: 30% (free, starter, plus) and 25% (pro, team,
> scale, unlimited).
>
> Those rates were chosen so every PAID plan grants exactly what the table below
> already says. **Free is the exception: a $0 price converts to $0 of credit**,
> where it previously carried $0.30. Free keeps its token allowance and local
> models.
>
> The `cost ceiling` column below is NOT the credit allowance any more. It is the
> fair-use bound on total weighted spend across every provider, local included,
> and a PAYG request does not check it — the wallet is the sole dollar bound.

# Plan Allowances — the one authoritative dollar figure per plan

**Last reviewed**: 2026-10-31
**Ground truth**: `apps/claw-auth-service/prisma/seeders/plan-catalog.json` (fresh
installs) and the `plans` table (a running install an operator may have tuned).

---

## Decision: where bought credit is checked past a token window (2026-12-25)

1. The check is made at the START of an answer. When the bought credit runs out inside one answer, the rest of that
   same answer may be held from the plan's own credit (capped, the user's own): an answer does not stop halfway.
   The next answer is refused.
2. A run with many calls (coding agent, jobs) is judged again at EVERY new step from fresh figures, so it cannot go
   on past the window once the bought credit is spent.
3. A call that costs no credit (local model, unpriced model, a job ClawAI pays) never passes a used-up window.

## Bought credit continues past the token window (2026-12-25)

A user with unspent **bought** credit, while credit charging applies to them, is no longer refused by a day,
week or month token window, on any plan, Free included. A call the window has no room for (its prompt does not
fit what is left) is held from the bought credit only, never the plan credit, and the windows keep counting.
Only a model that credit pays for passes: a local or unpriced model stays refused. When the bought credit is
used up, the answer in progress ends under the credit rules and the next one is refused. Unchanged: users
without bought credit or without charging, and the monthly money limit rules.

## The number

Each plan grants **one monthly dollar allowance** for paid cloud inference. It is
`Plan.monthlyProviderCostCeilingMicroUsd`, and since
[ADR-078](../13-adr/adr-078-payg-connector-credit.md) it is also the user's PAYG
credit `GRANT`. It is **not** three numbers.

| Plan          | Price /mo | **Monthly allowance** | % of revenue | Daily | Weekly | Concurrency |
| ------------- | --------: | --------------------: | -----------: | ----: | -----: | ----------: |
| **Free**      |        $0 |             **$0.30** |            — | $0.05 |  $0.15 |           1 |
| **Starter**   |        $5 |             **$1.50** |          30% | $0.15 |  $0.60 |           2 |
| **Plus**      |       $10 |             **$3.00** |          30% | $0.30 |  $1.20 |           3 |
| **Pro**       |       $20 |             **$5.00** |          25% | $0.50 |  $2.00 |           5 |
| **Team**      |       $50 |            **$12.50** |          25% | $1.25 |  $5.00 |          10 |
| **Scale**     |      $100 |            **$25.00** |          25% | $2.50 | $10.00 |          20 |
| **Unlimited** |      $200 |            **$50.00** |          25% | $5.00 | $20.00 |          30 |

The "Monthly allowance" and "% of revenue" columns above are the **provider-cost
ceiling** (fair-use bound on non-credit spend and on the `MONTH` token window).
Since ADR-209 they are not the connector credit.

### Monthly connector credit at 50% (ADR-209, 2026-10-31)

Credit = `monthly price x 5000 / 10000`. Worst case is a user who spends the
whole credit AND the whole ceiling every month (an upper bound: the ceiling covers
spend that does not draw the wallet).

**The amounts below are examples at the seed prices.** An administrator can change a plan's price and its credit rate.
What a user really gets is `active monthly price x the plan's own credit rate`, read when the grant is made
(`CreditGrantService.resolvePeriodGrant`). Since 2026-12-25 both numbers are those frozen on the price version the user is on (see "Shares of the price" below). An administrator sees the real value
on Admin > Plans > a plan, as the preview under "Connector credit rate"; users see it on the plan cards. The amount a
user was granted is in the admin credit ledger (`PLAN_GRANT`).

| Plan          | Price /mo | Credit before | **Credit now** | Ceiling | Credit + ceiling | % of price |
| ------------- | --------: | ------------: | -------------: | ------: | ---------------: | ---------: |
| **Free**      |        $0 |         $0.00 |      **$0.00** |   $0.30 |            $0.30 |          - |
| **Starter**   |        $5 |         $1.50 |      **$2.50** |   $1.50 |            $4.00 |        80% |
| **Plus**      |       $10 |         $3.00 |      **$5.00** |   $3.00 |            $8.00 |        80% |
| **Pro**       |       $20 |         $5.00 |     **$10.00** |   $5.00 |           $15.00 |        75% |
| **Team**      |       $50 |        $12.50 |     **$25.00** |  $12.50 |           $37.50 |        75% |
| **Scale**     |      $100 |        $25.00 |     **$50.00** |  $25.00 |           $75.00 |        75% |
| **Unlimited** |      $200 |        $50.00 |    **$100.00** |  $50.00 |          $150.00 |        75% |

No plan exceeds its monthly price. **Flag: on longer terms the credit is granted
from the MONTHLY price, so the customer pays less for the same credit.** Credit
alone is 55.6% (quarterly), 58.8% (semiannual) and 62.5% (yearly) of what is paid.
Adding the ceiling, **Starter and Plus on a yearly term reach 100% of revenue at
full draw (zero margin before gateway fees, i.e. a loss)**, and Pro and above reach
93.75%. Details in [margin-model.md](margin-model.md). Free: the catalog price is
$0 so the credit is $0 (a local dev database that gives Free a non-zero test price
shows 30% of that price).

**When users see it.** The grant is derived from the live plan, but a wallet only
takes a new grant when it rolls into a new UTC month, or a new paid month for a paying user (`CreditGrantService`,
`currentGrantPeriodKey`). Wallets already issued keep their balance, nothing is
topped up retroactively, and the plan cards show "50% of your plan price"
immediately. Deploy on 2026-10-31 UTC or earlier means every wallet gets the new
amount at its first roll on or after 2026-11-01 00:00 UTC.

Longer terms are discounted (10% quarterly, 15% semiannual, 20% yearly by default; an admin can change them per plan — [ADR-135](../13-adr/adr-135-term-discounts-derive-price-versions.md)). The allowance does not
change with the billing interval — it is granted per **period**, monthly either way.

### The same table in storage units

Every figure is integer micro-USD, and `monthlyTokenQuota` is **byte-identical** to
`monthlyProviderCostCeilingMicroUsd` by construction.

| slug      | `dailyTokenQuota` | `weeklyTokenQuota` | `monthlyTokenQuota` | `monthlyProviderCostCeilingMicroUsd` |
| --------- | ----------------: | -----------------: | ------------------: | -----------------------------------: |
| free      |            50,000 |            150,000 |             300,000 |                             "300000" |
| starter   |           150,000 |            600,000 |           1,500,000 |                            "1500000" |
| plus      |           300,000 |          1,200,000 |           3,000,000 |                            "3000000" |
| pro       |           500,000 |          2,000,000 |           5,000,000 |                            "5000000" |
| team      |         1,250,000 |          5,000,000 |          12,500,000 |                           "12500000" |
| scale     |         2,500,000 |         10,000,000 |          25,000,000 |                           "25000000" |
| unlimited |         5,000,000 |         20,000,000 |          50,000,000 |                           "50000000" |

**Production token pace (2026-12-02).** The table above is the original design. In production the daily, weekly and
monthly token pace of Free, Starter, Plus, Pro and Scale was later raised by administrators; the provider cost ceiling
column was not. On 2026-12-02 the owner raised the Team plan's pace the same way, to 6,000,000 a day, 42,000,000 a
week and 180,000,000 a month (migration `20261202150000_team_plan_daily_token_pace`, applied only to a row still
holding the old numbers). The Team **cost ceiling stays 12,500,000 micro-USD**, so the money the plan can spend did not
change. The catalog file keeps the design numbers above (its specs tie monthly tokens to the cost ceiling), so a fresh install
seeds the design values and only production carries the raised pace. Highlight Studio jobs use this daily pace (ADR-257).

---

The plan cards name the credit share as "N% of the monthly price" on every term (2026-12-25): a longer
term grants the same monthly credit, so "of your plan price" read as a share of what is paid. N comes from
the plan's `paygCreditPercentBps`.

## Two limits: tokens and money, whichever comes first (REQ-QUOTA-001, 2026-12-24)

Owner decision, effective from the release after 2026-12-24, with no trial period. A plan has **two separate limits**:

1. The **token windows** (day, week, month). They count tokens, whatever the model costs.
2. The **monthly money limit**, `Plan.monthlyProviderCostCeilingMicroUsd`: what the platform really paid the providers
   for this user in the current UTC month (a paying user: the current paid month, see "Paid months").

Whichever is reached first stops the user. Before this change only the token windows refused; the ceiling was stored and
nothing enforced it. After it, some Free and cheap-plan users are stopped earlier than before (the owner was told).

| Point             | Rule                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What counts       | The real cost of the month's calls the platform paid, free credit-connector requests included; a media or router call still running counts at its expected cost |
| What does not     | Calls paid from the user's credit (only while credit billing is on), text answers still running                                                                 |
| Unknown price     | Counts as no money; its tokens still count                                                                                                                      |
| Ceiling `null`    | No money limit                                                                                                                                                  |
| Ceiling `0`       | Blocked                                                                                                                                                         |
| Administrators    | Neither limit                                                                                                                                                   |
| What users see    | That the monthly usage limit of the plan was reached. Never the ceiling or the amount spent                                                                     |
| Raised token pace | Plans whose token pace was raised in production kept their ceiling, so the money limit binds there                                                              |

**How much is in the sum.** It depends on whether the user really pays the call from credit.

| Credit billing (`payg.credit.enabled`) | What counts toward the money limit                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Off (the default)                      | Every priced call: text and media (picture, video, sound, read aloud, transcription, router). Nobody is charged credit |
| On                                     | Calls the platform pays: free credit-connector requests and providers not billed in credit. Credit-paid calls do not   |
| Turned on in the middle of a month     | What was recorded before still counts; nothing is counted twice                                                        |

Media calls whose caller writes no usage row (picture, video, sound, transcription, router) are recorded by the credit
reserve and finalize as a platform-cost row (`is_payg = false`, no wallet or ledger entry). The row carries the expected cost
from the start and the real cost once settled; a call that is never settled, or settled without any measured amount, keeps the
expected cost, so it is never free. Local providers cost nothing.
Still not counted: a call that takes no credit hold and that its caller does not report as a platform cost (live
transcription chunks and some vendor calls), a media call with no published price, and a call made while the price lookup
is down.

**Changing the ceiling.** An administrator changes it in the plan form (micro-USD; blank = no money limit, 0 = blocked). Until
2026-12-24 the form showed the field but the plan create and update API dropped it without an error, so a typed change was never
saved. The upper bound is 1,000,000,000 micro-USD ($1,000), in the form and in the API.

### Bought credit continues past the money limit (owner decision, 2026-12-24)

Before: the limit stopped the user even with money left in the wallet. Now: a user at the limit who has **bought**
credit goes on, and each call the platform would have paid is taken from that bought credit. The plan's monthly
credit grant is not bought credit: it never unlocks anything, and it is not spent past the limit either. The refusal (`PROVIDER_COST_BUDGET_EXCEEDED`) is sent only
when plan money and bought credit are both used up. The token limit is unchanged.

On screen (2026-12-25): the web app says that adding credit lets the user go on only while credit is charged for that
user (`meteringEnabled` on the wallet snapshot, pilot accounts included). While it is off, or not yet known, the text is
the old one: wait for the next month or move to a larger plan. The Free plan may buy credit too (the purchase needs
`BILLING_CREDIT_TOPUP`, not a paid plan). A recording refused for this limit is published as
`PROVIDER_COST_BUDGET_EXCEEDED`, not as missing credit.

| Case past the limit                     | What happens                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Call that took no credit hold before    | Held and settled on bought credit only, at the model's list price                                    |
| Connector billed in credit              | Bought credit only: the plan grant and the free requests are plan money, and wait for the next month |
| Model with no published price           | Ollama cloud: not refused, not charged. Every other model, media included: refused as unpriced       |
| Only the plan grant is left             | Refused                                                                                              |
| Credit billing switched off (all users) | Refused, bought credit or not: nothing can be charged                                                |

#### Web searches and page reads (2026-12-25)

The same rule, per network call: asked again on every search and page read, in direct search, chat research and an
included Deep research job. A bought Deep research job is already paid and holds nothing.

| Case                                 | What happens                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| Under the money limit                | Nothing is held: the plan covers it                                           |
| Past it, bought credit covers it     | The vendor price is held from bought credit, charged on delivery, else freed  |
| Past it, no bought credit for it     | That call is not sent; the answer is written without it                       |
| Past it, credit billing switched off | Refused                                                                       |
| SearXNG or Ollama web, no price      | Counts as priced 0                                                            |
| Vendor priced 0                      | Continues, takes nothing                                                      |
| Vendor with no stored price, past it | Refused: credit cannot pay an unknown price. Logged, so the price gets stored |

### Ended trial, web searches and media (decisions, 2026-12-25)

- An ended or never granted trial starts no new paid work (REQ-TRIAL-001). Bought credit left carries it for calls that
  credit pays: built for transcription, pictures, sound, clips and a plain chat message with a picked model, not for deep
  research. Highlight and Live stay refused (REQ-TRIAL-002).
- Past the money limit a web search or page read runs only when bought credit pays for it (REQ-QUOTA-008).
- One request makes its media once, and what was made is kept (REQ-MEDIA-006).
- Naming an attached app gives the work to the app, not to the image or file maker (REQ-CONNECT-005).

The requirements are in the [requirements register](../02-business-product/requirements-register.md).

### Pilot users, tool fees and unheld costs (2026-12-25)

| Point                    | Rule                                                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pilot users              | Listed accounts are charged credit while credit billing is off for everyone else. Empty by default                                                                                                                      |
| Vendor tool fees         | Search and code-run fees are money in the hold and the money limit. They use no tokens. Counted once reported                                                                                                           |
| Cost with no hold        | Can be recorded against the month it happened. It never takes credit and is never refused                                                                                                                               |
| Work that takes no hold  | Can be asked first; it stops at the money limit, unless bought credit covers it for a user charged credit                                                                                                               |
| Expected cost            | A guess. It never refuses a user who has room left under the limit                                                                                                                                                      |
| Live and Highlight units | A new Highlight job or Live session is refused at the limit unless bought credit covers a user charged credit. Running work is not cut off while nobody is charged credit; a charged user pays units from bought credit |
| Finished Highlight costs | Count toward the money limit, except the part credit paid, a failure through our fault, a successful platform pick, or a cost that is not known                                                                         |
| Live run costs           | Live is held to the limit at session start; the platform's daily budget bounds the spend. A known open point is tracked internally                                                                                      |

### Shares of the price (owner decision, 2026-12-25)

Before: credit was the monthly price on sale times the plan's rate, read at each grant, and the money limit was a fixed
number per plan. So a price or rate change reached people who had already paid. Now every published price version keeps
three numbers that never change: the credit share, the limit share (may be empty) and the plan's monthly price.

| Point                             | Rule                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Each month, whatever the term     | Credit = monthly price x credit share; money limit = monthly price x limit share. No term discount, no daily cap               |
| No limit share, or a $0 price     | The plan's fixed money limit, as before                                                                                        |
| Who it applies to                 | The version bought, until a renewal or a new purchase. An admin grant keeps the version it was given with                      |
| A price or share change           | Publishes new versions for every term at once                                                                                  |
| Smaller plan inside a month       | Lowers the month's credit at once; what was already spent stays spent. Credit held by a running call stays until the call ends |
| Larger plan inside a month        | A paying user gets the difference for the time left at once (see "Paid months"); else the next month                           |
| Paying again after the plan ended | A new full month from the payment (see "Paid months" below)                                                                    |

The release that added this changes no price, share, credit or limit.

### Ollama cloud counts at Ollama's published prices (owner decision, 2026-12-24)

Before: Ollama cloud use was recorded without a cost. Now: it is priced from [ollama.com/pricing](https://ollama.com/pricing)
(read 2026-12-24; rows under `OLLAMA_CLOUD` in the routing price registry, seed v24, editable like every price). Two models

### Paid months: credit counts from the payment day (REQ-PLAN-CREDIT-003, 2026-12-25)

Before: credit and the money limit followed the calendar month, for paying users too.

- Only a paid subscription has paid months. Free, trial, admin grants and migrated users keep the calendar month.
- Months start at the payment instant and step by calendar month, always counted from that instant (30 January, 28
  February, 30 March). UTC.
- A payment gives as many months as it bought: 1, 3, 6 or 12. Grace days stay in the last month and give nothing new.
- A new purchase (first, again after a lapse, or before the old one ended) starts a new full month at once; what was
  left of the old month expires. A plan change on the same subscription does not restart the month.
- A refunded or charged-back payment followed by a new one inside the same month carries that month's use over, for
  credit and for the money limit.
- Upgrade inside a paid month (a default, **not yet confirmed by the owner**): the difference between the two monthly
  credits, times the share of the paid month left, is added at once. It follows the prorated price paid. Repeated events
  add nothing; going down and up again never gives more; the next paid month gives the full new credit.
- The plan's credit and money limit use this month. Token windows, feature counters, the free-request count and admin
  reports stay on the calendar.
- A subscription bought before this release stays on the calendar month until the next purchase.

have an off-peak price; the peak price is used, because the registry has no time of day. A cloud model without a
published price (`clef`, `clef-2`, and any model not on that page) stays unknown: it adds no money, is never charged a
stand-in price and is never refused for it. A local Ollama runtime stays free.

### The connector credit rate saves (owner decision, 2026-12-24)

Before: the plan form showed `paygCreditPercentBps` and the API dropped it. Now: it saves (0 to 10,000 basis points),
with an audit record of who changed it, before and after. Since 2026-12-25 it applies to new purchases and renewals (below); credit already granted this
period is neither taken back nor topped up. Existing plans keep their rate until an administrator saves a new one.

**One grant per month (2026-12-24).** The month's credit is given once however many requests arrive together. Before,
several first requests of a month at the same moment could each add a full grant. A move to a smaller plan within the
month still replaces the grant once, so that month rightly shows two grant rows and one expiry.

Highlight jobs and document translations refuse at the money limit too, with the usage-limit message rather than a token one; a running Highlight job pauses and can resume the next month.

## AI-written files per day (ADR-110, 2026-09-19)

Chosen by the owner: daily limits, generous, with Free at 15. Exports of an
answer the user already has never count, because no model runs.

| Plan      | AI-written files / day |
| --------- | ---------------------: |
| Free      |                     15 |
| Starter   |                     30 |
| Plus      |                     75 |
| Pro       |                    200 |
| Team      |                 no cap |
| Scale     |                 no cap |
| Unlimited |                 no cap |

This is a count, and it sits on top of the token allowance above, not instead
of it. A file writer call is typically 2–8k weighted tokens, so Free's daily
token pace ($0.05, 50,000 tokens) usually binds before the 15th large file.
Stored as `plan_feature_rules` rows (`FILE_GENERATION`, `DAY`); a change is
one row, and it survives redeploys.

A plan with no `FILE_GENERATION` rule (a new custom plan) gets `auth.fileGenerationsPerDayDefault` (15) since
2026-12-22; before that it was refused.

## Files made without AI per day (2026-12-22)

Owner decision: converting, editing, trimming, merging or zipping a file runs no model, so it costs **no tokens**. It
is a count per UTC day.

| Plan                                    | Files made without AI / day |
| --------------------------------------- | --------------------------: |
| Free                                    |                          20 |
| Starter                                 |                          60 |
| Plus                                    |                         150 |
| Pro                                     |                         500 |
| Team                                    |                       2,000 |
| Scale                                   |                       2,000 |
| Unlimited                               |                       2,000 |
| Custom plans that existed on 2026-12-22 |                          20 |
| Custom plans made later                 |   the admin setting (20) \* |

\* `auth.fileTransformsPerDayDefault`, used while the plan has no number of its own.

- Stored as `plan_feature_rules` rows (`FILE_TRANSFORM`, `DAY`). The admin plan API sets both daily counts with
  `maxFileTransformsPerDay` and `maxFileGenerationsPerDay`: a number, `null` (no cap) or `0` (off). A change is audited and
  survives redeploys and reseeds.
- Only a file that was checked and delivered counts: one slot per finished file, so "as pdf and word" takes two. A failed job gives its
  slot back. A slot held by a job that died comes back after `auth.fileReservationStaleSeconds`.
- What counts as what:

  | Work                                                                   | AI-written count | Without-AI count | Tokens  |
  | ---------------------------------------------------------------------- | :--------------: | :--------------: | :-----: |
  | Convert, trim, merge, zip, OCR, compare, fill a template               |        no        |       yes        |   no    |
  | Change words or cells in an Office file (a model writes the plan)      |        no        |       yes        |  plan   |
  | Text or a link the user gave, laid out as a document with no AI writer |        no        |       yes        |   no    |
  | A new file the AI writes                                               |       yes        |        no        |   yes   |
  | A whole document translated                                            |        no        |       yes        |   yes   |
  | Audio or video from a platform link, with its summary                  |        no        |        no        | summary |
  | Exporting an answer the user already has                               |        no        |        no        |   no    |

- Platform links are limited per user per day by `platform-media.perUserPerDay` (20), not by the plan. The owner allowed charging them in
  tokens (2026-12-22). The file itself is free; the summary is a model call made through `FileHelperModelManager`, the user's own call path,
  so it is paid in tokens like any answer. The same holds for the plan of an Office edit.
- Failed jobs are free, so they have a cap of their own: `auth.fileFailuresPerHour` (30) per user and hour, for both counts together.
- **What a failed file costs the user (owner decision 2026-12-23, ADR-319):** nothing, when our own fault means no file came out (our renderer,
  worker, scanner or storage was away, full or refused what our model wrote; our service restarted; our timeout; the chosen model returned nothing
  usable). Then the daily place **and** the AI tokens of that try come back (a user on credit gets the credit back), and the reply says so.
  It costs what it cost when the user pressed Stop, the user's own file is broken, locked, too big or unsupported, the plan limit was reached, or
  a file was delivered (one of two formats delivered is a delivery). Refunds are capped at `auth.fileTryRefundsPerHour` (10) per user and hour.
- Why it is built this way: [ADR-319](../13-adr/adr-319-files-made-without-ai-cost-no-tokens-and-have-a-daily-count.md).
- Nothing here changes a margin number: this work uses our own processor, not a paid provider.

## Media features per plan (ADR-122, 2026-09-25)

Owner decision: **Free keeps the basics, paid gets everything.** Image
understanding (a model that can see, or OCR + an honest note), voice notes
(transcription, PAYG-metered on its own) and short video are on every plan.
The four entitlements below are the paid half. Image generation on Free is unlocked by PAYG credit ([ADR-139](../13-adr/adr-139-credit-unlocks-media-generation.md)); filmed video, the single clip included, needs a paid plan even with credit; audio generation (speech and music) uses the same `allowImageGeneration` unlock and the same metering ([ADR-215](../13-adr/adr-215-audio-generation-speech-and-music.md)). The multi-scene video is different on Free: one drawn 15 s video a month paid by the platform, never from credit, and no filmed video even with credit (see the paragraph under the table and [media-pricing.md](media-pricing.md)).

| Plan      | Image generation / edit | Helper vision | Text-to-speech | Max video length analysed (`maxVideoSeconds`) |
| --------- | :---------------------: | :-----------: | :------------: | --------------------------------------------: |
| Free      |   no (credit unlocks)   |      no       |       no       |                                          60 s |
| Starter   |           yes           |      yes      |      yes       |                                         600 s |
| Plus      |           yes           |      yes      |      yes       |                                         600 s |
| Pro       |           yes           |      yes      |      yes       |                                         600 s |
| Team      |           yes           |      yes      |      yes       |                                         600 s |
| Scale     |           yes           |      yes      |      yes       |                                         600 s |
| Unlimited |           yes           |      yes      |      yes       |                                         600 s |

Why each one is paid:

- **Image generation / edit** (`allowImageGeneration`) — every generation is a
  real per-image provider charge (gpt-image-1 high 1024² is $0.167). Free has
  no connector credit to pay it from (30% of $0 is $0), so it would only ever
  have been refused at the PAYG hold anyway; the plan gate says so honestly
  and earlier, before the vision prompt hop spends anything.
- **Helper vision** (`allowHelperVision`) — a second paid model describing an
  image the chat model cannot see. Free still gets the image's OCR text and a
  truthful "this model cannot see it" note.
- **Text-to-speech** (`allowTextToSpeech`) — per-character provider cost
  (`ttsPerCharacterMicroUsd`: tts-1 $15 / 1M characters) or Gemini TTS audio
  tokens ($10 / 1M). **Enforced** since batch 9: chat-service's
  `POST /chat-messages/:id/speech` answers 403 `PLAN_FEATURE_DISABLED` before
  any hold, and the "Read aloud" control is dimmed with the plan reason.
- **Max video length analysed** (`maxVideoSeconds`) — the longest video the AI will _read_ (frame extraction), not the length of a video it _makes_. `null` unlimited, `0` disabled.
  Ten minutes on every paid tier, **including Unlimited**: ffmpeg frame
  extraction is local CPU that no PAYG surface prices yet, so no tier is
  uncapped until it is. Enforced by the video batches.
  **Owner decision (2026-09-25): `maxVideoSeconds` = 600 for every paid plan,
  Unlimited included — never `null`.** Revisit only if ffmpeg CPU becomes a
  PAYG-metered surface.

**Video from credit, and the Free video (owner decisions 2026-12-24; on for users since that evening, after live tests of a filmed, a drawn and a Free plan video):** every paid plan makes drawn and
filmed video from its credit; Free gets one drawn 15 s video a month, paid by the platform at a fixed price, never from the wallet or
the free allowance. Longest video 60 s by default (an admin setting). Filmed video, music and pictures carry a 20% margin. Details,
prices and wording: [media-pricing.md](media-pricing.md). The 60 s in the Free row above is the analysis cap, not the length of a made video. The longest made video is the admin setting `media.video.maxSeconds` (60 by default), the same for every plan; the per-plan fields for filmed and drawn video that were proposed are **not built**.

Stored as `Plan` columns (`allow_image_generation`, `allow_helper_vision`,
`allow_text_to_speech`, `max_video_seconds`), edited in the admin plan editor.
Existing installs are moved by migration `20260925200000_add_media_plan_gates`
by slug; an administrator-created custom plan keeps the free defaults until an
operator switches it on. A trial carries the gates of the plan it trials.
ADMIN bypasses all four.

## Which limit binds first, and why that question exists

A request can be refused by any of nine windows. Three of them are denominated in
the same dollars, and **that is the whole reason this page exists**:

| Window                   | Unit            | Binds when                                             |
| ------------------------ | --------------- | ------------------------------------------------------ |
| `DAY` / `WEEK` / `MONTH` | weighted tokens | The user has spent their daily / weekly / monthly pace |
| `PROVIDER_COST`          | micro-USD       | The monthly cost ceiling is reached                    |
| `CREDIT_GRANT`           | micro-USD       | The wallet's perishable half is empty                  |
| `CREDIT_PURCHASED`       | micro-USD       | The wallet's bought half is empty                      |
| `CONCURRENCY`            | slots           | Too many in-flight requests                            |
| `CHATS` / `MESSAGES`     | counts          | Daily thread / message caps                            |

`1 weighted token === 1 micro-USD` (`WEIGHTED_TOKENS_PER_USD === MICRO_USD_PER_USD`,
guarded by `billing.constants.spec.ts:26`). So `MONTH`, `PROVIDER_COST` and
`CREDIT_GRANT` are **the same dollars measured three ways**, and they are seeded to
the same number so that **none of them binds before the others**.

**What actually binds first, in practice:**

1. **`DAY`** — a burst of work in one afternoon hits the daily pacing window long
   before the month runs out. This is the limit most users meet.
2. **`WEEK`** — a sustained heavy week.
3. **`CREDIT_GRANT` / `MONTH` / `PROVIDER_COST`** — the monthly wall, all three at
   once, at which point the user is offered a top-up. Once `PURCHASED` credit
   exists, `CREDIT_PURCHASED` is what keeps them working past it.
4. **`CONCURRENCY` / `CHATS` / `MESSAGES`** — shape limits, not spend limits.

**The invariant that keeps this honest**: a shorter window may never allow more
than a longer one (`findQuotaWindowConflicts`, enforced on plan create and update
with `PLAN_QUOTA_WINDOWS_INCOHERENT`;
[rule 28](../../rules/28-billing-integrity-and-api-contracts.md)). Every row above
widens as the window lengthens.

**`null` means unlimited, `0` means disabled.** They are never interchangeable, and
neither participates in the comparison above.

---

## What changed, and why nobody lost

Every tier's monthly allowance **went up or stayed equal** in the PAYG migration.
That is what made it safe to migrate a live entitlement.

| Plan      | Before |  After | Delta  |
| --------- | -----: | -----: | ------ |
| free      |  $0.30 |  $0.30 | —      |
| starter   |  $0.75 |  $1.50 | +$0.75 |
| plus      |  $1.75 |  $3.00 | +$1.25 |
| pro       |  $4.00 |  $5.00 | +$1.00 |
| team      | $11.00 | $12.50 | +$1.50 |
| scale     | $24.00 | $25.00 | +$1.00 |
| unlimited | $50.00 | $50.00 | —      |

### Free stayed at $0.30 on purpose

A conservative option showed Free at $0.00. It kept $0.30 because its seeded
description is _"Try every frontier model with a small daily allowance"_ — $0
makes that copy false, and Free is the only funnel the free trial has (30 days by default; the length is a per-plan setting).

Free's previous windows were **incoherent**: `300,000/day` against a `20,000/week`
ceiling. The real enforced allowance was about **$0.02 a week** while the pricing
page advertised fifteen times that per **day**. It is now a widening
`$0.05 / $0.15 / $0.30`.

### Existing installs

Moved by `prisma/seeders/plan-payg-allowance.seeder.js`, **not** by a
`plan-catalog` version bump — trace `plan-catalog.seeder.js`'s `run()` on an
install where v2 already ran and every plan takes the else-branch, so a v3 bump
would apply the new allowances to **zero rows** and report success.

Every update is **targeted at the old value**. An operator who has already tuned a
plan keeps their number and the seeder reports it skipped. Two installs of the same
release can therefore enforce different allowances — read the table, do not assume
the release.

---

## Checkout-term discount (1 / 3 / 6 / 12 months)

Checkout offers four commitment lengths, not two. `BillingInterval` is
`MONTHLY`, `QUARTERLY` (3 months), `SEMIANNUAL` (6 months), `YEARLY` (12
months), and each has its own immutable `PlanPriceVersion` row — there is no
"apply a discount at checkout" code path, and there must never be one: a
discount computed at the moment of payment is a number that can be raced,
mis-rounded, or disagree between the price shown and the price charged.

The formula, computed **when the monthly price or a discount changes** (never at
checkout), from each plan's own monthly price and its three discounts
([ADR-135](../13-adr/adr-135-term-discounts-derive-price-versions.md)):

`amount = round(monthlyMinor x months x (10000 - discountBps) / 10000)`

| Interval     | Months | Default discount | Column                                 |
| ------------ | ------ | ---------------- | -------------------------------------- |
| `QUARTERLY`  | 3      | 10%              | `plans.quarterly_discount_bps` = 1000  |
| `SEMIANNUAL` | 6      | 15%              | `plans.semiannual_discount_bps` = 1500 |
| `YEARLY`     | 12     | 20%              | `plans.yearly_discount_bps` = 2000     |
| `MONTHLY`    | 1      | none             | —                                      |

Yearly at 20% is exactly `monthly x 12 x 80 / 100` (Plus at $10 a month is $96.00
a year). `round()` is a single `Math.round` at the one minor-unit boundary —
never truncated, never re-derived from a float at render time. An admin sets
the monthly price (`POST /admin/plans/:id/price-versions`, MONTHLY only) and the
discounts (`PUT /admin/plans/:id/interval-discounts`); the service mints the
derived versions in one transaction. Publishing a longer-term price by hand is
refused with `PLAN_INTERVAL_PRICE_DERIVED`.

**History.** Before 2026-09-30 quarterly and semiannual were a flat 10% and yearly
was a seeded ten-months-for-twelve figure (~16.7%). The `plan-interval-discounts`
seeder (v1) re-priced every existing plan once, retiring the old versions;
existing subscriptions keep the version they bought.

### Deploy order matters on an existing install

A fresh install gets all four `PlanPriceVersion` rows the moment
`plan-catalog` seeds a plan for the first time. An **existing** install is
different: `plan-catalog`'s run-once guard means its `run()` — and the
`upsertPrices` call inside it that would create the QUARTERLY/SEMIANNUAL rows —
never executes again once that install's `plan-catalog` version has already
completed, which is every install seeded before this feature shipped. Without
`plan-quarterly-semiannual-pricing.seeder.cjs` running at least once, an
existing install's checkout page can show the 4-way term selector with two of
its four options priced as "unavailable" forever — the frontend has nothing
wrong with it; the price rows simply do not exist. That seeder must run before
any deploy that expects all four checkout terms to actually be purchasable on
an install that predates this feature. `plan-interval-discounts` then runs after
it and re-derives all three longer terms from each plan's live monthly price, so
an install that skipped a step still ends on the 10 / 15 / 20% figures.

---

## Sign-off status

**These figures need a named business owner and do not have one.**

| Figure                                                 | Status                                                                                                                                                                             |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connector credit = 50% of price                        | **Owner order 2026-10-31 (ADR-209).** Worst case incl. ceiling: see the table above.                                                                                               |
| 25–30% of revenue as allowance (provider-cost ceiling) | **Unsigned.** Chosen during planning as a defensible band, not derived from measured usage. See [margin-model.md](margin-model.md).                                                |
| Free at $0.30                                          | **Unsigned**, but low-risk: it is the current live figure, unchanged.                                                                                                              |
| The daily/weekly split                                 | **Unsigned.** Derived to satisfy the widening invariant, not from a pacing study.                                                                                                  |
| 10% / 15% / 20% term discounts                         | **Owner direction 2026-09-30** (product owner; the individual's name is not recorded in the repository). Not derived from a margin floor — see [margin-model.md](margin-model.md). |
| Lowering any of these later                            | **Needs notice.** See [rollout-and-notice.md](rollout-and-notice.md) — the allowance is now customer-visible, so it is a commitment rather than an internal knob.                  |

The right evidence is one full billing period of `credit_ledger_entries` data:
median and p95 monthly spend per plan, and the fraction of users who hit each wall.
Until then these are estimates that were reviewed, not measurements.

## Deep research jobs per month (launched to everyone 2026-12-18)

A plan includes a number of Deep research jobs per UTC month and a job size. Owner decision 2026-12-13, a ladder of +5 per
tier from Starter; on the public launch (2026-12-18) the owner cut Free from 5 to 2 jobs a month, and a trial gets Free's numbers. Every number is a plan setting an administrator can edit, and it is shown on plan cards from the live
catalogue, never typed into copy.

| Plan      | Jobs per month | Job size |
| --------- | -------------- | -------- |
| Free      | 2              | Standard |
| Starter   | 10             | Standard |
| Plus      | 15             | Standard |
| Pro       | 20             | Standard |
| Team      | 25             | Large    |
| Scale     | 30             | Large    |
| Unlimited | 50             | Large    |

Unlimited had no cap at the launch; the money-cap change of 2026-12-18 (below) set it to 50.

A custom plan starts at 0 (none) and Standard until an administrator decides. Deep research is public (`deep_research.public`
is on and the main switch is Everyone); the allowance service enforces the count and the price of a job past it. Platform side
(research-service config, admin editable): up to 3 jobs at once, and a monthly platform money cap of 325 USD that the owner
calls temporary and may change. Production was changed through the audited admin APIs; the seeds and column defaults now
match, and no migration rewrites an edited row.

**When a job counts (owner decision 2026-12-13, enforced 2026-12-18):** a job counts once its first search is sent. With no
report, the count and the dollar come back. A partial report (some sections written) counts. A list of sources with no
written report, whether the writer's source list or a Compare or lab card whose models could not be asked, is not a
report: the count returns, and a job paid over the cap or bought is refunded once. The user is told in 13 languages.

**Price per plan.** A plan may set its own price for a job past the included count (an admin field on the plan form; empty =
the one price from the settings, today USD 1.00). The customer sees the price in their display currency; the charge stays in USD.
Worst case for a Free account is about USD 4.05 a month (see the billing threat model).

### Money cap per included job and the bought budget (2026-12-18, ADR-311)

Each plan also carries the most one included Deep research job may spend (`deepResearchMaxCostMicroUsdPerJob`, shown on plan cards as
"up to $X of research per job", always from the catalogue). Owner decision 2026-12-18; every number is editable per plan in the admin plan form.

| Plan      | Jobs per month | Money cap per job |
| --------- | -------------- | ----------------- |
| Free      | 2              | $1.00             |
| Starter   | 10             | $1.00             |
| Plus      | 15             | $1.50             |
| Pro       | 20             | $2.00             |
| Team      | 25             | $3.00             |
| Scale     | 30             | $5.00             |
| Unlimited | 50             | $10.00            |

A trial gets Free's numbers; administrators are open. A custom plan has no cap until an administrator sets one (the platform
default of the research bounds then applies). After the monthly count a user can buy one more job with a **budget** of $1 to $20
(`auth.deepResearchBudgetMinMicroUsd` and `...MaxMicroUsd`), started at their plan's cap. The budget is taken from credit, the job may spend it
minus a 10.6% platform fee (`auth.deepResearchBudgetMarginBps` = 1060; there was no earlier markup setting to reuse), the unused part is refunded, no report is a full
refund, and cancelling before the first search is free. Free's 2 per month is set by the marketing slice's seed change; Unlimited's 50 is set by the money-cap migration only where it was still empty.

## Related

- [ADR-078](../13-adr/adr-078-payg-connector-credit.md) — why this is one number and not three
- [margin-model.md](margin-model.md) · [topup-pricing.md](topup-pricing.md) · [rollout-and-notice.md](rollout-and-notice.md)
- [`docs/06-data/plan-and-quota-specification.md`](../06-data/plan-and-quota-specification.md) — the technical quota contract
- [`rules/28-billing-integrity-and-api-contracts.md`](../../rules/28-billing-integrity-and-api-contracts.md) — the widening invariant

## Free requests on credit connectors (ADR-142, 2026-10-01)

A user with no credit may still try the cloud providers: the live **Free plan gives 1 request per UTC month** (read on
2026-12-24; an administrator sets the number, and it was 10 when ADR-142 was written), one total across all credit
connectors; **every paid plan gets 0** (they pay with credit). The window is monthly, never daily. The platform absorbs
the provider cost, bounded per request by `min($0.15, monthlyProviderCostCeiling / allowance)`. `null` = unlimited,
`0` = none. Only token-priced surfaces qualify; image, video, transcription and speech never do. Edit it per plan in the
admin plan form (`creditConnectorFreeRequestsPerMonth`); raise the plan's provider-cost ceiling with it, because each
request's budget shrinks as the count grows.

## Free allowance meter and price limit (ADR-162)

Free's credit-connector requests are also bounded by a **$0.25 monthly provider-cost meter** and a **$5.00 per million output tokens price limit** (`creditConnectorFreeBudgetMicroUsd`, `creditConnectorFreeMaxModelOutputMicroUsd`). The meter sits inside the plan's $0.30 provider-cost ceiling, so it can only tighten it. A dearer model is not covered and AUTO routing avoids it. Paid plans have neither (no free allowance). Edit both per plan in the admin plan form, in dollars.

## Bought credit carries an ended trial (2026-12-25)

With credit charging on for the user and bought credit left, an ended trial no longer refuses a picture, a filmed clip
a generated sound or a new transcription: the call is held from the bought credit only and settled there, never from the plan grant. It is
asked again on every new call. Work that credit does not pay stays refused: live sessions, Highlight jobs, searches,
deep research, video projects, local and unpriced models. Chat is covered for a plain message with a picked model only; the answer is the only thing held, and AUTO, research, modes and regenerate stay refused.
With charging off nothing changes.
