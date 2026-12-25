# Drift Log

Every intended change of direction in the product, the business, the scope or the
market: what was true, what is true now, why, who decided, and what it touched.
Append-only — a reversal is a new entry that references the old one.

The decision behind an entry lives in its ADR; the current state lives in the
page the entry names. This log is the history between them.

| Field          | Meaning                                                   |
| -------------- | --------------------------------------------------------- |
| Area           | product · business · market · scope · architecture · UX   |
| Before / After | The direction before and after, in one line each          |
| Why            | The evidence or reason                                    |
| Decided by     | A named owner, or the gap marker when unknown             |
| Impact         | Users, revenue, cost, schedule, risk                      |
| Touched        | The requirements and documents updated in the same change |

---

## DRIFT-001 — From "one subscription" to "Every AI, one workspace" (2026-09-26)

- **Area:** product, business, market.
- **Before:** "Every Frontier AI Model, One Subscription." ClawAI described as a
  local-first AI orchestration platform; the story was model access and routing
  on a subscription.
- **After:** "Every AI, one workspace." A full AI workspace that sees, hears,
  researches and builds — pay-as-you-go first, teams and business customers,
  local-first and privacy as the differentiator.
- **Why:** the product shipped well past chat between 2026-08-25 and 2026-09-26
  (see the [flagship catalog](flagship-features.md)), and the business is moving
  towards pay-as-you-go credit ([ADR-078](../13-adr/adr-078-payg-connector-credit.md)),
  which "one subscription" contradicts.
- **Decided by:** the owner, 2026-09-26.
- **Impact:** public copy, the README, the wiki and every agent router change.
  No price, plan limit or entitlement changes. Risk: the teams pillar
  over-promises if copy names features that are not built — bounded by
  [REQ-POS-005](requirements-register.md#req-pos-005).
- **Touched:** [ADR-126](../13-adr/adr-126-every-ai-one-workspace-positioning.md),
  [product vision](../01-executive-context/product-vision.md),
  [business overview](../01-executive-context/business-overview.md),
  [competitive analysis](../01-executive-context/competitive-analysis.md),
  [requirements register](requirements-register.md) REQ-POS-001…006,
  root `README.md`, `wiki/`, `CLAUDE.md` and every agent router.
  Frontend marketing copy is changed in a separate, parallel batch.

---

## DRIFT-002 — "One subscription" copy removed from public pages, Team plan stops promising pooling (2026-09-29)

- **Area:** product, market.
- **Before:** DRIFT-001 changed the slogan, but 30-odd marketing, comparison, FAQ
  and SEO strings in all 13 locales still said "one subscription", and the Team
  plan's seeded description promised "shared workspaces and a large pooled
  allowance" (pooling is not built, REQ-POS-005).
- **Now:** the teams FAQ answer and the "teams" persona line no longer promise a
  shared workspace: they describe administrator-managed accounts and say shared
  billing, pooled allowances and single sign-on are not available today. Those
  strings say "one workspace" (competitor and plan-specific uses of
  "subscription" are untouched); the Team description reads "A large monthly
  allowance for heavy daily use." Existing installs are updated by a migration
  guarded on the old text, so an operator's own wording survives.
- **Why:** "one subscription" contradicts pay-as-you-go credit and the
  "Every AI, one workspace" slogan; the Team text overclaimed an unbuilt feature.
- **Decided by:** the owner, 2026-09-29 ("do them and finish").
- **Impact:** public copy only. No price, quota or entitlement changes.
- **Touched:** `apps/claw-frontend` locale files, comparison, coding-agent and SEO
  constants (13 locales); `apps/claw-auth-service` plan-catalog seed and
  migration; [REQ-POS-005](requirements-register.md#req-pos-005);
  [flagship catalog](flagship-features.md).
- **Guarded by:** `one-subscription-wording.test.ts` (per-locale phrase list and the
  teams FAQ), `repositioning-slogan-keys.test.ts` and `plan-catalog-pricing.seeder.spec.ts`
  (no plan promises pooling).

## DRIFT-003 — Saving from chat is decided by a model, not by keywords (2026-09-30)

- **Area:** product.
- **Before:** ADR-127 chose a deterministic keyword path with no model: one
  target per turn, a guessed memory type, always a new pack, a templated reply.
- **Now:** a planner model decides memory / context pack / both, the answering
  model confirms, existing packs can be chosen (and are asked for), and a saved
  card with deep links is persisted (ADR-134). The keyword path is the fallback.
- **Why:** owner direction in chat, 2026-09-30 ("not just keyword detection but
  AI intelligence").
- **Who:** owner; implemented by the coding agent.
- **Touched:** REQ-CHAT-006, ADR-134, ADR-127 addendum, rule 57 §11.

## DRIFT-004 - Draft social post claims do not match the plans (2026-10-03)

- **Area:** business/marketing.
- **Before:** the draft LinkedIn post said "10 requests per day" on top models, 1M tokens a day, a 90-day trial.
- **Now (code):** Free credit-connector allowance is one monthly total, set to 10 by the owner on 2026-10-03 (was 2); Free is 20k tokens a day; the trial is 30 days; paid plans pay from wallet credit. Copy in all 13 locales already says "per month".
- **Why:** owner asked to verify the post against the code.
- **Who:** owner; audited by the coding agent.
- **Touched:** ADR-142, `docs/business/plan-allowances.md`, `plan-catalog.json`, `seed.cjs`.
- **Status:** done (code and docs); the post text is the owner's to correct. **Priority:** medium

## DRIFT-005 — Thread author disagreement is arbitrated, not treated as failure (2026-10-25)

- **Area:** product, quality.
- **Before:** every author had to produce the exact same draft hash before the
  Judge ran. A single dissent could consume another full generation round and
  still fail the job at its round limit.
- **Now:** authors vote for the strongest candidate and the Judge selects and
  reviews a candidate in that round; the Critic independently reviews the
  selected draft. The owner sees the plurality agreement percentage. Dissent
  alone does not block readiness.
- **Why:** the Judge is the designated arbiter; author preference is not a
  publication gate. The owner explicitly requested this change on 2026-10-25.
- **Who:** owner; implemented by the coding agent.
- **Impact:** fewer wasted generation rounds and clearer review status. Existing
  spend caps and Judge, Critic, citation and safety gates remain in force.
- **Touched:** [REQ-THREADS-002](requirements-register.md#req-threads-002),
  [ADR-190](../13-adr/adr-190-thread-author-preferences-are-arbitrated-by-the-judge.md),
  [Threads product spec](clawai-threads-product-spec.md).

---

## DRIFT-006 — From "the AI writes a file" to "any file, from one short message" (2026-12-22)

- **Area:** product, scope.
- **Before:** chat made new files from words, and an existing file could only be read.
- **After:** chat also converts, edits, combines and sends the user's own files, understood from one to four words in any UI language. A file that
  was not asked for counts as the worst error.
- **Why:** the owner wants users to be served without long prompts or other tools, and asked for the whole range at once.
- **Decided by:** the owner, 2026-12-22.
- **Impact:** a second daily count for work without AI, no tokens; a new isolated service; media kept short and small, no extra server memory.
  Handing back media from platform links breaks YouTube's terms and can put our YouTube upload access at risk; the owner accepted this and it has
  an admin switch, on by default. Office to PDF, running code and background removal wait.
- **Touched:** [ADR-317](../13-adr/adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md) to ADR-321, [file studio specification](file-generation-spec.md), [plan allowances](../business/plan-allowances.md),
  [flagship features](flagship-features.md), [feature catalog](feature-catalog.md), [roadmap](product-roadmap.md).

---

## DRIFT-007 — From "one short clip" to a checked multi-scene video, a voice chain and vendor tools (2026-12-24)

- **Area:** product, scope, business, architecture.
- **Before:** chat made one short video clip from one video model, speech came from OpenAI and Gemini, and the chat model had no vendor search or code tool.
- **After:** chat can make a multi-scene video from a checked storyboard (filmed scenes Grok first then Google, drawn scenes as second choice and for Free), with a voice chain of several vendors, music with a backup, a speech-to-text chain, and web search and code runs by the chat model's own vendor. Filmed video, music and pictures carry a 20% margin. Everything starts OFF for video.
- **Why:** the owner wants video, voice and the vendors' own tools in chat, with every limit an admin setting. Nothing has been tried with a real vendor yet.
- **Decided by:** the owner, 2026-12-24 (answers kept in [the spec](video-voice-and-vendor-tools-spec.md)).
- **Impact:** new vendor cost lines and a margin; a new image-service table pair for projects; the video path needs file-service compose and three off switches turned on in order. Money wording in ADR-329 and rule 78 ("charged at the start") does not match the code (each step holds its own money); the owner must pick which is right.
- **Touched:** [REQ-MEDIA-001](requirements-register.md#req-media-001) to REQ-MEDIA-005, [ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md), [rule 78](../../rules/78-a-generated-video-is-a-checked-storyboard.md),
  [flagship features](flagship-features.md), [feature catalog](feature-catalog.md), [roadmap](product-roadmap.md), [media settings table](../06-data/media-tools-settings.md).

---

## DRIFT-008 — Token quota: the design counts cost, the code counts raw tokens (found 2026-12-24)

- **Area:** business, money.
- **Before (design):** one quota unit is one millionth of a dollar of provider cost (`packages/shared-constants/src/billing.constants.ts`, [plan allowances](../business/plan-allowances.md)).
- **After (code):** a settled request without a credit hold counts its raw tokens, whatever the model costs (`quota.service.ts`, `recordAttribution`). A run of about 660,000 tokens on two cheap models cost about $0.09 at the stored prices and counted as $0.67.
- **Why:** _Unknown: no decision was found that chose raw tokens._
- **Decided by:** the owner, 2026-12-24: both. Real cost and tokens each stop the user, whichever comes first ([REQ-QUOTA-001](requirements-register.md)).
- **Impact:** cheap models use up a plan too fast; a costly model's output counts for less than it costs. The coding agent's `--max-spend` stops too early on cheap models.
- **Also found:** the plan's monthly cost ceiling is stored but no caller of the check that enforces it was found, and live daily token limits (Free 1,000,000) differ from the documented daily amounts (Free $0.05).
- **Touched:** nothing changed yet; the change is planned for the next release.
- **Update 2026-12-24:** built, waiting for its live check. Tokens still count raw; the plan's monthly cost ceiling now refuses
  beside them ([REQ-QUOTA-001](requirements-register.md)). The "Impact" line stays true for the token windows. The sum holds only
  what the platform paid: calls paid from the user's credit are bounded by the wallet instead. The daily-limit difference in
  "Also found" is still open.

---

## DRIFT-009 — Bought credit continues past the plan's monthly money limit (2026-12-24)

- **Area:** business, money.
- **Before:** the plan's monthly money limit on real provider cost refused the user, also one who still held bought credit; Ollama cloud use had no price in that sum.
- **After:** a user with bought credit continues on it and stops when it runs out; the monthly grant does not count. Ollama cloud counts at Ollama's published prices; local models stay free.
- **Why:** the user paid for that credit; a provider cost that is counted nowhere cannot be limited.
- **Decided by:** the owner, 2026-12-24.
- **Also settled:** past the limit a connector billed in credit takes bought credit only too; the plan grant waits (it was spent first in the first build of the same day).
- **Impact:** changes what [REQ-QUOTA-001](requirements-register.md) refuses. Built and unit tested; no live check yet.
- **Touched:** [REQ-QUOTA-002](requirements-register.md), REQ-QUOTA-003.

## DRIFT-010 — The monthly credit grant is given once (2026-12-24)

- **Area:** money.
- **Before:** the documents said one grant a month; the code could start a period more than once, because the wallet was not checked again.
- **After:** the code matches the documents: one grant per decision, whatever arrives together. A downgrade within the month still makes a second, smaller grant row.
- **Why:** each extra grant is credit nobody paid for. It did not depend on the credit billing switch.
- **Decided by:** a defect against a settled rule, no new decision. Old wallets are not corrected; that is a separate choice.
- **Impact:** proven on a real database with ten parallel callers; no live check yet.
- **Touched:** [billing threat model](../03-architecture/billing-threat-model.md), [plan allowances](../business/plan-allowances.md).
