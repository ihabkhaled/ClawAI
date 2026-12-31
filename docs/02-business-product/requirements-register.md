# Requirements Register

Product and business requirements that are not owned by a single feature spec:
positioning, cross-cutting commitments, and requirements found missing. A
feature's own requirements stay in its spec under this folder or in
`docs/features/<feature>/02-product-requirements.md`; this register links to
them rather than copying them.

**Rules.** An id is never reused. Entries are never deleted — a dropped
requirement keeps its row with why and who decided. The history column is
append-only. A requirement inferred rather than stated by the owner is marked
_inferred_ until the owner confirms it.

| Status  | Means                                                              |
| ------- | ------------------------------------------------------------------ |
| current | In force as written                                                |
| changed | In force, reworded or reprioritised; the history says from what    |
| missing | Needed, not yet specified or built; a question for the next intake |
| dropped | No longer wanted; kept so it is not re-proposed                    |

---

## Positioning (ADR-126)

### REQ-POS-001

- **Statement:** The product's public slogan is "Every AI, one workspace." and its
  description is "Every frontier AI model in one workspace that sees, hears,
  researches and builds. Pay as you go, bring your team, or run it on your own
  hardware."
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-09-26
- **Acceptance:** the README, the product vision and the marketing site carry the
  same wording; no surface still leads with "One Subscription".
- **Touches:** [product-vision.md](../01-executive-context/product-vision.md),
  root `README.md`, `apps/claw-frontend` marketing copy (separate batch).
- **History:** 2026-09-26 created ([DRIFT-001](drift-log.md)).

### REQ-POS-002

- **Statement:** Every feature named in public copy or the README traces to
  wired, shipped code, recorded in the [flagship catalog](flagship-features.md)
  with an evidence path. Partial features carry their limit; unbuilt ones are
  not named.
- **Status:** current · **Priority:** high
- **Source:** owner instruction, 2026-09-26 ("never invent facts")
- **Acceptance:** each flagship row has an evidence path and a status; the
  catalog's gap table lists what copy must not claim.
- **Mechanism:** the audit step in
  [`skills/change-the-product-positioning.md`](../../skills/change-the-product-positioning.md);
  no automated check exists yet.
- **History:** 2026-09-26 created.

### REQ-POS-003

- **Statement:** Pay-as-you-go is the lead commercial story: usage is metered as
  connector credit and shown in the visitor's currency.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-09-26
- **Acceptance:** met by shipped code (flagship 9). Numbers stay in
  [`docs/business/`](../business/README.md).
- **History:** 2026-09-26 created.

### REQ-POS-004

- **Statement:** The whole product runs on the customer's own hardware, with
  local models available, as a supported deployment.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-09-26 (pillar "local-first and privacy")
- **Acceptance:** met by shipped code (flagship 14); local AI is opt-in at
  install.
- **History:** 2026-09-26 created.

### REQ-POS-005

- **Statement:** A team or business customer can hold one account with several
  members, shared billing and pooled usage.
- **Status:** missing · **Priority:** _Unknown - ask the owner and record the answer._
- **Source:** implied by the owner's "bring your team" pillar (2026-09-26) —
  _inferred_. Also implied by the Team plan's seeded description, "Shared
  workspaces and a large pooled allowance"
  (`apps/claw-auth-service/prisma/seeders/plan-catalog.json`).
- **Current state:** not built. Users are admin-managed on one install, each with
  their own plan and quota. The only organisation model is the coding-agent
  fleet's, which is API-only.
- **Until built:** copy says "bring your team" and describes admin-managed users,
  roles, plan grants and usage statistics; it does not promise seats, shared
  billing or pooling. The Team plan description no longer overclaims
  (2026-09-29, text only: "A large monthly allowance for heavy daily use.").
- **History:** 2026-09-26 created; 2026-09-29 Team plan description corrected (owner
  approved a text-only change).

### REQ-POS-006

- **Statement:** Business customers can sign in with SSO (SAML or OIDC).
- **Status:** missing · **Priority:** _Unknown - ask the owner and record the answer._
- **Source:** _inferred_ from the teams/business pillar, 2026-09-26.
- **Current state:** not built for the web app. A SAML callback exists in
  `apps/claw-agent-service/src/modules/fleet/controllers/saml.controller.ts` but
  creates no session and has no UI.
- **History:** 2026-09-26 created.

## Found missing during the audit

### REQ-SEC-001

- **Statement:** Only a member (with a sufficient role) of a coding-agent
  organisation may list its members or devices, add a member, or set its SAML
  metadata.
- **Status:** done · **Priority:** high (security)
- **Source:** found by the ADR-126 flagship audit, 2026-09-26.
- **Current state:** fixed in commit `cbe566511`. `OrganizationAccessService`
  (`apps/claw-agent-service/src/modules/fleet/services/organization-access.service.ts`)
  checks the caller's own membership in the service layer. Members may read the
  member list; OWNER/ADMIN may add members, change the policy, set SSO metadata
  and read the device matrix; only an OWNER may grant OWNER; re-adding an
  existing member is 409. Outsiders, including platform admins, get 404.
  Production had 0 organisations when fixed, so nothing was exploited.
- **Governing rule:** [rules/16](../../rules/16-authentication-and-authorization.md) (IDOR).
- **History:** 2026-09-26 created; fixed the same day.

## Chat supremacy program (2026-09-29)

Intake audit: [`chat-capability-audit-2026-09.md`](../14-risk-debt/chat-capability-audit-2026-09.md) ·
benchmark: [`chat-competitive-benchmark-2026-09.md`](chat-competitive-benchmark-2026-09.md).

### REQ-CHAT-001

- **Statement:** A user can branch a conversation from any message, get back to
  the source from the branch, and see the branches cut from a conversation. A
  branch inherits the conversation up to the fork point (text, attachments,
  settings, privacy switches) and never anything said after it — including via
  cross-thread retrieval.
- **Status:** done · **Priority:** high
- **Source:** Chat Supremacy prompt pack, Batch A (owner, 2026-09-29).
- **Current state:** ADR-130 — lineage columns, full-field copy, family
  exclusion, `GET /chat-threads/:id/lineage`, lineage strip + thread-list icon.
  Merge-back is not built (no product decision on what a merged message is).
- **History:** 2026-09-29 created and delivered (Batch 1).

### REQ-CHAT-002

- **Statement:** Privacy defects found by the intake audit are fixed before
  further memory-dependent features: memory extraction must honour a chat's
  `useMemory=false`, and a chat with `useCrossThreadContext=false` must not be
  retrieved INTO other chats.
- **Status:** done · **Priority:** high (privacy)
- **Source:** intake audit defects 3–4, 2026-09-29 (_inferred_ — owner to confirm
  the intended semantics of the per-chat switch).
- **Current state:** fixed 2026-09-30 (Batch 3). `message.completed` carries
  `useMemory`; memory-service skips extraction when it is false. Cross-thread
  candidates require BOTH switches on. The settings copy in 13 locales now says
  both directions (and no longer claims cross-thread is off by default, which
  was untrue). Owner answer (2026-09-30): **no** — "Use memory" off does NOT stop the chat
  reading your other chats; only "Use relevant previous chats" controls reading.
  The two-way reading is confirmed; the _inferred_ mark is removed.
- **History:** 2026-09-29 created; 2026-09-30 delivered.

### REQ-CHAT-003

- **Statement:** A user can select text in any earlier message, quote it into
  the composer (up to 3), and ask about it; the answer knows exactly which text
  was meant, and the quote stays visible on the sent turn.
- **Status:** done (messages) · **Priority:** high
- **Source:** Chat Supremacy prompt pack, Batch B (owner, 2026-09-29).
- **Current state:** ADR-131. Quoting from citations, file previews, research
  reports and generated documents waits for batches M and D.
- **History:** 2026-09-30 created and delivered (Batch 2).

### REQ-CHAT-004

- **Statement:** A user can answer the same question again with a model of
  their choice (or AUTO), and can edit a question without deleting the
  conversation after it.
- **Status:** done · **Priority:** high
- **Source:** Chat Supremacy prompt pack, Batch E (owner, 2026-09-29).
- **Current state:** ADR-132. Regenerate also gained the plan/quota check it
  was missing. Still open in batch E: send an answer to Repair/Verify/Compare
  from the message, and "continue" a truncated answer.
- **History:** 2026-09-30 created and delivered (Batch 4).

### REQ-CHAT-005

- **Statement:** An answer's inline `[n]` opens the exact source the model was
  given under that number — and never a source it was not given.
- **Status:** done (main chat) · **Priority:** high
- **Source:** Chat Supremacy prompt pack, Batch M (owner, 2026-09-29).
- **Current state:** ADR-133, rule 41 §16. Compare/lab lanes, file-page
  provenance and a grounded-vs-model-knowledge marker are not built.
- **History:** 2026-09-30 created and delivered (Batch 5).

### REQ-CHAT-006

- **Statement:** When the user asks, in their own words, to remember something
  or add it to their context, a model decides memory, context pack or both,
  saves the right text with the right memory type, asks which pack when the user
  has packs and did not name one, shows a saved card with links to the exact
  item, keeps it in the chat history, and the AI confirms it is done.
- **Status:** done · **Priority:** high
- **Source:** owner, in chat, 2026-09-30 (with the four design choices recorded
  in ADR-134).
- **Current state:** ADR-134. Changing a memory's type happens on the Memory
  page (the card's link opens the editor), not on the card.
- **History:** 2026-09-30 created and delivered (Batch 6).

### REQ-CONNECTOR-001

- **Statement:** An administrator can register an OpenAI-compatible provider
  and configure encrypted connector credentials; synced model identity remains
  distinct through model catalog and routing.
- **Status:** partial · **Priority:** high
- **Source:** owner prompt packs, 2026-10-03.
- **Current state:** ADR-157, `docs/features/runtime-managed-connector-providers/`.
  Custom definitions and protected built-in status controls are implemented.
  Live migration, RBAC and product QA remain open. NVIDIA NIM's protocol path
  is mocked; no live call is claimed.
- **Who:** owner; implemented and evidence-recorded by the coding agent.

## ClawAI Threads

### REQ-THREADS-001

- **Statement:** A user can turn a private chat into a sourced publication through
  bounded multi-model review, then approve it before it becomes public; approved
  work supports moderated community participation and independent discovery.
- **Status:** current · **Priority:** high
- **Source:** owner-approved prompt pack decisions, 2026-10-04.
- **Acceptance:** see the [Threads product spec](clawai-threads-product-spec.md)
  for content types, disclosure, approval, citations, spend cap, moderation,
  deletion, and indexing requirements.
- **Current state:** the baseline publication workflow is live. A production
  review on 2026-10-25 found an already-published thread and a separate run that
  failed before Judge arbitration; local reliability fixes are recorded in
  [REQ-THREADS-002](#req-threads-002). This register is not deployment evidence.
- **History:** 2026-10-04 created for the ClawAI Threads delivery plan.

### REQ-THREADS-002

- **Statement:** Thread generation treats author votes as preferences among
  candidate drafts. In every round the Judge receives the candidates and their
  agreement percentage, selects and reviews one candidate, and the Critic reviews
  that selected draft. Dissent alone does not fail a round. Votes and reviews are
  checkpointed so a retry resumes saved work instead of repeating completed
  model calls.
- **Status:** current · **Priority:** high
- **Source:** owner request, 2026-10-25; see [ADR-190](../13-adr/adr-190-thread-author-preferences-are-arbitrated-by-the-judge.md).
- **Acceptance:** 50 deterministic local replay cases with split, tie and majority
  preferences pass the Judge and Critic quality gates (target at least 45/50);
  no live-provider reliability rate is inferred from the mock replay.
- **Current state:** all 50 local replay cases pass. The Judge and Critic score,
  citation and safety checks remain required. Owner-edited single drafts report
  author agreement as information only.
- **History:** 2026-10-25 created and implemented; no database migration.

## Media tools: video, voice, music, vendor tools (2026-12-24)

Spec: [video-voice-and-vendor-tools-spec.md](video-voice-and-vendor-tools-spec.md). Decision: [ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md). All entries below were given by the owner before the build; what has run live is said under each one.

### REQ-MEDIA-001

- **Statement:** A chat request for a video can become a multi-scene project: a checked storyboard, filmed scenes (Grok first; Google first for best quality; each is the other's fallback) or drawn scenes, a voice, music, captions and one finished file. The price is shown before it starts, and above a set amount the user confirms with Start.
- **Status:** current · **Priority:** high
- **Source:** owner answers before the media-tools build, 2026-12-24.
- **Acceptance:** a real run on a test account makes a playable file inside the length and cost limits; a stopped project keeps and pays only finished scenes. Met on 2026-12-24 for a filmed and a drawn video.
- **Current state:** ON in production since 2026-12-24, after a live test passed (the owner's condition); the seeded defaults stay off. Voice and captions ran; the judge step has not. Credit billing is off (REQ-CREDIT-ON-001). Details: [spec](video-voice-and-vendor-tools-spec.md).
- **History:** 2026-12-24 created.

### REQ-MEDIA-002

- **Statement:** Video is available on every paid plan, paid from credit. The Free plan gets one 15-second drawn video per month with the ClawAI end card. Default length is 15 seconds; 60 seconds is the seed maximum and an admin can raise it.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** Free user gets exactly one drawn video a month; a second is refused with a clear message; a paid user is charged from credit.
- **Current state:** the Free rule is in image-service settings (`media.video.freePerMonth` 1, `freeMaxSeconds` 15) plus the plan slug `free` in code; the plan-feature check is only in chat-service.
- **History:** 2026-12-24 created.

### REQ-MEDIA-003

- **Statement:** The platform adds a 20% margin to filmed video, music and pictures. There is no margin on chat tokens, voice, reading speech or vendor tool calls. The platform pays for one repeat of a bad scene. When we fail to give a file, the tokens come back.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** the stored vendor cost stays unchanged and the margin and charged amount are stored beside it; a failed job refunds.
- **Current state:** `auth.mediaMarginBps` 2000, applied in auth-service only. The unused `media.marginPercent` key in image-service was removed on 2026-12-24.
- **History:** 2026-12-24 created.

### REQ-MEDIA-004

- **Statement:** Generated voice tries the best vendor first and then several fallbacks (Google only as a fallback); an admin can reorder them. There is no dependence on a direct ElevenLabs account. Real people are allowed in video relying on vendor filters; minors and sexual content about real people stay refused.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** each slot can be changed in admin settings; the answer names the voice that spoke.
- **Current state:** four admin slots, default order Grok, ElevenLabs (via OpenRouter), Gemini, Gemini Lite. The owner confirmed this order on 2026-12-25 (Grok stays first); the question is closed. The ElevenLabs voice (through OpenRouter) answered a live test on 2026-12-25.
- **History:** 2026-12-24 created.

### REQ-MEDIA-005

- **Statement:** The chat model's own vendor may run web search and code during an answer; this is ON, metered, and never used inside deep research. Marketing page, plans page, billing text and docs must mention these features before launch.
- **Status:** current · **Priority:** medium
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** a tool run is billed from a priced row; a missing price means the tool is not offered.
- **Current state:** built, ON by default for paid plans; the Free plan is off (`chat.vendorToolsFreePlanEnabled` false). The owner said "also with extra payment", so whether Free should be on is a question, not settled.
- **History:** 2026-12-24 created.

### REQ-CONNECT-001

- **Statement:** Every connector is synced, its models are available, practically all of them have a price in the admin pages, and each
  connector is proven with a tiny prompt.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-24.
- **Acceptance:** no selectable model without a price; one recorded short answer per connector.
- **Current state:** _Unknown per connector: not re-measured when this was written._
- **History:** 2026-12-24 created, from the audit of undocumented orders.

### REQ-CONNECT-002

- **Statement:** Every tool a connector offers (image, video, audio, transcription, media analysis) is used across chat, Highlights, live and
  research where it helps, priced and switched on. Every model, Claude included, can produce a video through tools. Video size and length
  have an admin maximum.
- **Status:** current · **Priority:** high
- **Source:** owner orders, 2026-12-24. Details: REQ-MEDIA-001 to 005.
- **Acceptance:** each tool has a price, a switch and a surface that uses it.
- **Current state:** in progress.
- **History:** 2026-12-24 created.

### REQ-CONNECT-003

- **Statement:** A user connects a platform (GitHub, GitLab, Bitbucket, Jira, Google and others) and any chat mode, compare included, may read
  or change it after asking: allow once or always allow.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-23.
- **Acceptance:** proven in chat for each published platform; unpublished platforms stay hidden.
- **Release rule (owner, 2026-12-24):** each platform is shown to every user as soon as it passes live: one read, and one write that asks
  first. Google waits for its app verification. **Changed for Google, 2026-12-25:** the nine Google apps are shown to
  everyone before verification and proof; the verification warning is accepted.
- **Current state:** built; a few platforms published, the rest hidden until proven.
- **History:** 2026-12-24 created; release rule added the same day. 2026-12-25 Google exception added; the nine Google
  apps published.

### REQ-NAV-001

- **Statement:** On phone and tablet the menu has the same order as the side menu. The X, the phone's Back button and a second press on Menu all
  close it. The version shows in the top bar on every screen size.
- **Status:** current · **Priority:** medium
- **Source:** owner order, 2026-12-24.
- **Acceptance:** the three ways to close it work; the version is visible from phone to large monitor.
- **Current state:** released in v1.332.8.
- **History:** 2026-12-24 created.

### REQ-DOCS-001

- **Statement:** Everything the owner says and everything the code decides is written in the repositories, however small: code, decisions,
  product, business, backend, frontend, the wiki, documents, rules, skills and the agent router files. What matters most becomes a rule. It
  happens without a command and without the plugin, in ClawAI, the coding agent and the watchdog.
- **Why:** there is no Confluence, Jira, ClickUp or Google Docs. The wiki and the files on GitHub are the only documentation.
- **Status:** current · **Priority:** highest
- **Source:** owner orders, 2026-10-31 and 2026-12-24 (repeated). Rule: [rule 65](../../rules/65-akinator-runs-on-every-change.md).
- **Acceptance:** in each repository a code commit without a document is refused, also when its message only claims one.
- **Current state:** held. The coding agent and watchdog checks were run on 2026-12-24 in throwaway copies: both refused a code change with
  no `Docs:` line, and one that said "Docs: updated" and changed no document. No check can prove that every spoken sentence was written
  down; rereading the request before "done" covers that.
- **History:** 2026-12-24 created.

### REQ-AGENT-001

- **Statement:** The ClawAI coding agent does the work: it writes, tests, commits and pushes, with its own subagents. The Claude windows only
  brief, watch, review and coordinate. A failure is fixed in the agent, released, installed, and the same task is given again.
- **Status:** current · **Priority:** high
- **Source:** owner orders, 2026-12-24. Rule: [rule 77](../../rules/77-work-lands-in-small-slices.md) item 17.
- **Acceptance:** a listed task is finished by the agent on a model that stays inside the spend limit.
- **When it fails (owner, 2026-12-24):** after two failures of the same task, one more try on a stronger model that is not Claude, inside
  the same spend limit.
- **Current state:** not met. No low-cost model has finished a real task yet, so no group of agents runs. Since v1.334.0 the tools reach
  gateway models natively; the first run after it made 38 tool calls with no refusal and was stopped by the account's daily limit.
- **History:** 2026-12-24 created; failure rule added the same day.

### REQ-QUOTA-001

- **Statement:** A plan is limited by the real cost of the AI AND by tokens. Whichever limit is reached first stops the user.
- **Why:** tokens count every model the same, so a cheap model used a plan up too early and a costly one could cost more than was counted.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-24: both limits, from the next release, without a trial period. The owner was told that some Free and
  cheap-plan users will be stopped earlier than today.
- **Acceptance:** a user at the monthly cost ceiling of their plan is refused before the provider is called, with a message that names the
  limit; a user under both limits is never refused; the admin sees both numbers.
- **Current state:** built 2026-12-24, waiting for its live check. auth-service compares the month's platform-paid cost (settled, plus
  media and router calls still running at their expected cost) with the plan's ceiling; chat, agent starts, long-job holds and calls that take no credit hold refuse at it; administrators see both
  numbers ([plan allowances](../business/plan-allowances.md), [DRIFT-008](drift-log.md)). Usage paid from credit is not in
  the sum. Credit billing is off today, so every priced call counts, media included.
- **History:** 2026-12-24 created; built the same day.

### REQ-QUOTA-002

- **Statement:** A user at the plan's monthly money limit who still has bought credit continues on that credit and stops when it runs out.
- **Why:** they paid for that credit.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-24.
- **Acceptance:** refused only when plan money and bought credit are both used up; the monthly grant does not count and is not spent past the limit; no double charge; parallel requests cannot spend more than was bought.
- **Current state:** built 2026-12-24 in auth-service; unit and real-database concurrency tests passed; live check not run. It has no effect while credit billing is off. Ollama cloud is charged only after the credit meter sends it.
- **History:** 2026-12-24 created.

### REQ-QUOTA-003

- **Statement:** Ollama cloud use counts toward the monthly money limit at Ollama's own published prices. Local models stay free.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-24.
- **Acceptance:** a listed model's use is recorded with its cost; a model without a published price is recorded as unknown, never refused and never charged a made-up price.
- **Current state:** built 2026-12-24 (price seed v24); live check not run.
- **History:** 2026-12-24 created.

### REQ-QUOTA-004

- **Statement:** A provider cost that took no credit hold is recorded once and counts toward the money limit of the month it happened.
- **Status:** current · **Priority:** high
- **Source:** lead order for the credit pilot, 2026-12-25.
- **Acceptance:** no credit moves; the limit never refuses the record; one row per request id; a known id with another user or amount is refused; an older month than the previous one is refused.
- **Current state:** built 2026-12-25 in auth-service; unit and real-database tests passed; live check not run. No service calls the route yet.
- **History:** 2026-12-25 created.

### REQ-QUOTA-005

- **Statement:** Work that takes no hold can ask first whether the user may start.
- **Status:** current · **Priority:** high
- **Source:** lead order for the credit pilot, 2026-12-25.
- **Acceptance:** 402 at the money limit; the expected cost alone never refuses a user with room left; bought credit counts only for a user charged credit; administrators pass.
- **Current state:** built 2026-12-25 in auth-service; unit and real-database tests passed; live check not run. No service calls the route yet.
- **History:** 2026-12-25 created.

### REQ-QUOTA-006

- **Statement:** Vendor tool fees are held and counted as money, never as tokens.
- **Status:** current · **Priority:** high
- **Source:** lead order for the credit pilot, 2026-12-25.
- **Acceptance:** a full-length answer with 2 searches is charged the model cost plus both fees, each fee once.
- **Current state:** built 2026-12-25 in auth-service; the callers do not send the fee yet.
- **History:** 2026-12-25 created.

### REQ-QUOTA-007

- **Statement:** Credit charging can be switched on for listed accounts only, before it is switched on for everyone.
- **Status:** current · **Priority:** high
- **Source:** owner approval relayed by the lead, 2026-12-25: one test account first, then everyone.
- **Acceptance:** audited; empty by default, and then nothing changes for any user; ignored when the main switch is on; the main switch is never changed by it; a hold open when a user is taken off the list still settles once.
- **Current state:** built 2026-12-25 in auth-service; unit and real-database tests passed; live check not run.
- **History:** 2026-12-25 created.

### REQ-PLAN-CREDIT-001

- **Statement:** The plan form's connector credit rate saves.
- **Status:** current · **Priority:** medium
- **Source:** owner answer, 2026-12-24.
- **Acceptance:** an administrator's new rate is stored, audited and published on new price versions: it applies to new purchases and renewals, never to a term already paid or to credit already granted.
- **Current state:** built 2026-12-25 with REQ-PLAN-CREDIT-002; unit and real-database tests passed; live check not run.
- **History:** 2026-12-24 created (applied from the next grant). 2026-12-25 changed by owner decision: applies to new purchases and renewals.

### REQ-PLAN-CREDIT-002

- **Statement:** A plan's monthly credit and monthly money limit are shares of its monthly price, fixed on the price version the user bought.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-25.
- **Acceptance:** credit = monthly price x credit share and limit = monthly price x limit share, each month, whatever the term, without the term discount; both shares 0 to 100% and together at most 100%; a version without a limit share keeps the plan's fixed limit; release day changes nobody's credit or limit; an admin grant keeps the version it was given with; no month is granted twice.
- **Current state:** built 2026-12-25 in auth-service; unit and real-database tests passed; live check not run. No price, share or switch value is changed by it.
- **History:** 2026-12-25 created.

### REQ-PLAN-CREDIT-003

- **Statement:** A plan's credit and monthly money limit count from the day the customer paid, not from the first of the calendar month.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-25 ("From the payment day").
- **Acceptance:** each monthly payment gives exactly one month of credit, at once; a yearly payment gives 12 monthly credits; a customer who pays again after the plan ended gets the credit with the payment; no payment gives credit twice.
- **Current state:** built 2026-12-25 in auth-service ([plan allowances](../business/plan-allowances.md)); unit and
  real-database tests passed; independent review done and its fixes applied; live check not run. An upgrade inside a
  paid month adds the difference for the time left: a default, **not yet confirmed by the owner**. A subscription
  bought before this release keeps the calendar month until the next purchase.
- **History:** 2026-12-25 created. 2026-12-25 built.

### REQ-HEAL-001

- **Statement:** The self-healing service collects error reports of the coding agent and also prepares fixes. Nothing is pushed before review.
- **Status:** current · **Priority:** medium
- **Source:** owner answer, 2026-12-24.
- **Acceptance:** a report becomes a tested fix that waits for a reviewer; the intake service itself never runs a model or a command
  ([ADR-229](../13-adr/adr-229-wolverine-planes-and-incident-intake.md)).
- **Current state:** intake and the part that prepares fixes are built, and every switch is off. Run end to end locally with a stand-in model; no run
  with a real model yet. It may be switched on only for our own test accounts, with a small-balance account and a watched first run
  ([runbook](../11-runbooks/runbook-self-healing.md)).
- **History:** 2026-12-24 created; the same day the fix preparation was built, switched off.
  2026-12-25 go-live steps written; only enrolled accounts' report text reaches the agent.

### REQ-OPS-001

- **Statement:** Old test copies, logs and reports on the work computer are kept when they may be useful, never staged or committed, always
  ignored by git, and described in the documents without any secret or personal detail.
- **Status:** current · **Priority:** medium
- **Source:** owner answer, 2026-12-24.
- **Acceptance:** `git status` never lists them, and a document says what each kind is for.
- **Current state:** met. Kept outside the repository or in ignored folders (checked with `git check-ignore`, 2026-12-24) and described in
  the [local artifacts policy](../08-runtime-devops/local-artifacts-policy.md).
- **History:** 2026-12-24 created; description written the same day.

### REQ-OPS-002

- **Statement:** A full backup is taken before and after every release, with or without a database migration.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-15. Decision: [ADR-304](../13-adr/adr-304-production-backups-and-disk-hygiene.md).
- **Acceptance:** a release does not go ahead without the first backup; a failed second backup is visible on the release run; an
  emergency override exists ([runbook](../11-runbooks/runbook-backups.md)).
- **Current state:** built 2026-12-24; not yet proven on a real release. A host without the backup tool warns and deploys.
- **History:** 2026-12-24 recorded from the 2026-12-15 order.

### REQ-OPS-003

- **Statement:** The Node.js version is written in one place, so that an update is one small change.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-24. Decision: [ADR-330](../13-adr/adr-330-the-node-version-lives-in-nvmrc.md).
- **Acceptance:** `npm run node:bump -- x.y.z`, a commit and a push update development, CI and production; a test fails on
  any other written version.
- **Current state:** built 2026-12-24; not yet proven on a release.
- **History:** 2026-12-24 created from the order.

### REQ-OPS-004

- **Statement:** Docker disk clean-up removes only the build cache and unused images.
- **Why:** the disk is shared with other projects and holds databases that cannot be made again.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-24. Rule: [rules/34](../../rules/34-gate-economy-and-machine-resources.md) item 13.
- **Acceptance:** no clean-up removes another project's images or containers, any volume or any database. Test databases and package
  caches are not approved for removal. The server keeps its stricter list (dangling images only,
  [runbook](../11-runbooks/runbook-production-disk-cleanup.md)).
- **Current state:** a rule for people and agents; no automatic check.
- **History:** 2026-12-24 created.

## Owner decisions of 22 to 25 December 2026 (added 2026-12-25)

These were decided but had no home, or only part of one. "Not live" and "not built" mean exactly that.

### REQ-PRICE-001

- **Statement:** New monthly prices: Free $0, Starter $7, Plus $15, Pro $25, Team $60, Scale $120, Unlimited $250. A customer may use
  up to 60% of the price in AI costs: 40% as credit and 20% as the monthly money limit.
- **Why:** price, credit and limit follow each other, so every plan covers its own costs.
- **Status:** current · **Priority:** high · **Live**
- **Source:** owner answers, 2026-12-25.
- **Acceptance:**
  - per month: Starter $2.80 credit and $1.40 limit; Plus $6 and $3; Pro $10 and $5; Team $24 and $12; Scale $48 and $24;
    Unlimited $100 and $50;
  - a yearly plan gets the same credit and limit each month as the monthly plan, never the whole year at once;
  - no daily money cap inside the month; bought credit continues past the limit;
  - administrators can change prices, the credit share and the limit share later, without a release;
  - an existing paying customer gets the new price only when they pay again, after an email that tells them first; nobody's
    credit or limit changes on a release day; administrator grants keep the terms they were given with;
  - the plan pages say 40%, not 50%.
- **Current state:** the new monthly prices and both shares are published on claw-ai.co, set through the admin API. A
  customer who had paid before keeps their price version until they pay again. The price-change email is built and ships
  switched off ([rollout and notice](../business/rollout-and-notice.md)).
- **History:** 2026-12-25 created; prices published and the fresh-install seed brought in line the same day.

### REQ-CREDIT-ON-001

- **Statement:** Credit charging is switched on after a test: first on a local copy, then on one live test account; when one use
  takes the right amount exactly once, it is switched on for everyone.
- **Why:** the owner decided media is paid from credit, and the switch must be proven before it affects customers.
- **Status:** current · **Priority:** high · **Charging is OFF**
- **Source:** owner answer, 2026-12-25.
- **Acceptance:** both tests pass before the switch; the plan money limit release is live first; customers are told before,
  because Free users then need bought credit for credit-billed models and media.
- **Free plan once charging is on (owner decision, 2026-12-25):** pictures, voice, songs and the more expensive models need
  bought credit; basic chat and one short drawn video a month stay. There is no separate free allowance. The pricing page
  says so first, then one live account is checked, then charging applies to everyone.
- **Current state:** in preparation; see the acceptance list.
- **History:** 2026-12-25 created.

### REQ-REFUND-001

- **Statement:** A refund by hand of bought credit stops at the unspent part. Example: $30 bought and $20 spent allows at most
  $10 back.
- **Why:** a refund returns what was not used.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-25. Rule: [credit refund and reversal](../business/credit-refund-and-reversal.md).
- **Acceptance:** a larger refund is refused; a refund is also refused when the unspent balance cannot be read.
- **Current state:** built in payment-service; live from the release that carries it.
- **History:** 2026-12-25 created. Answers the open question of who may return more than the unspent credit: nobody.

### REQ-CONNECT-004

- **Statement:** OpenRouter `:batch` models are hidden from the chat picker, keep their price and are used for background work
  that may wait (Highlights, bulk translation, deep research steps, nightly work), at about half the price. A router with a
  variable price gets an estimate from the prices of the models it routes to, marked as an estimate.
- **Status:** current · **Priority:** medium
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** no `:batch` model is offered in chat; a background job uses the batch API; every estimated price says so.
- **Current state:** the models are hidden and routers are priced as estimates
  ([media pricing](../business/media-pricing.md)). The background use of batch models is **not built**.
- **History:** 2026-12-24 decided; 2026-12-25 recorded.

### REQ-ROUTE-001

- **Statement:** A Gemini model is the LAST backup, and only a backup, in two chains: the one that reads each chat message and the
  one that plans a web search. The other backups stay, including OpenAI while its account is empty; a retired model is removed.
- **Why:** chat and search keep working when the first providers are down, and cost nothing extra while they are up.
- **Status:** current · **Priority:** medium
- **Source:** owner answers, 2026-12-23 (message reading) and 2026-12-24 (web search; remove only the retired model).
- **Acceptance:** Gemini is asked only after the models before it fail.
- **Current state:** live. Search planning:
  [ADR-327](../13-adr/adr-327-web-search-planning-ends-with-a-paid-backup-the-platform-pays.md). The reading chain is admin data,
  published 2026-12-23.
- **History:** 2026-12-25 recorded.

### REQ-AGENT-002

- **Statement:** The coding agent's command sandbox is on by default. Tab completion stays off until tested live. Screen control
  is released on by default once all 55 misuse tests pass.
- **Why:** the sandbox limits what a command can touch; the other two can act for the user and must be proven first.
- **Status:** current · **Priority:** high
- **Source:** owner answers, 2026-12-24.
- **Acceptance:** the released defaults match, and the 55 tests pass before screen control is on.
- **Current state:** _Unknown - check the coding agent's repository._ The server switch for screen control is off by default
  ([agent guide](../04-backend/service-guide-agent.md)).
- **History:** 2026-12-24 first "off until tested live"; the same evening changed to on once the 55 tests pass.

### REQ-AGENT-003

- **Statement:** The coding agent gets the main features of about ten rival coding agents (from their public documents only),
  connects to 100 or more software platforms, and can create every kind of file, picture, video and document.
- **Status:** current · **Priority:** medium
- **Source:** owner order, 2026-12-23.
- **Acceptance:** each platform is checked against its vendor's pages before it is listed; no copied or decompiled code.
- **Current state:** open; not met.
- **History:** 2026-12-23 ordered; 2026-12-25 recorded.

### REQ-AGENT-004

- **Statement:** The old chat engine is moved off case by case and removed only after many checks prove that nothing uses it.
- **Status:** current · **Priority:** medium
- **Source:** owner answer, 2026-12-24. Related:
  [ADR-328](../13-adr/adr-328-the-agent-run-start-carries-the-old-chat-engines-options.md).
- **Acceptance:** every case is moved and tested, and use of the old path is shown to be zero before it is deleted.
- **Current state:** cases are being moved; the old engine is still there.
- **History:** 2026-12-25 recorded.

## Trials, limits, media and purchases (added 2026-12-25)

### REQ-TRIAL-001

- **Statement:** An account whose trial is over, or was never granted, starts no new paid work anywhere. It gets the same answer as in chat.
- **Why:** every surface that costs the platform money follows one rule.
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** new Live sessions, Highlight work, research, video projects and transcription are refused with `PLAN_TRIAL_EXPIRED`; work that is running finishes (with credit billing on, a later paid step of it needs bought credit), saved results stay readable, a scheduled post is still sent; paying accounts and administrators are unchanged.
- **Current state:** built; live from the release that carries it. The live check needs an ended-trial account and has not run.
- **History:** 2026-12-25 recorded.

### REQ-TRIAL-002

- **Statement:** Bought credit that is left carries an account past an ended or never granted trial, only for calls that credit pays.
- **Why:** they paid for that credit.
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** with credit billing on, a call paid from bought credit runs; work the platform pays stays refused; with credit billing off nothing changes.
- **Current state:** built for transcription, pictures, sound, clips and a plain chat message with a picked model; not built for
  deep research. Highlight and Live stay refused (lead decision, 2026-12-25). Live from the release that carries it.
- **History:** 2026-12-25 recorded.

### REQ-QUOTA-008

- **Statement:** Past the monthly money limit a web search or page read runs only when bought credit pays for it. Otherwise it stops with the limit message.
- **Why:** the same rule as for model calls ([plan allowances](../business/plan-allowances.md)).
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** the cost is held and settled against bought credit; without bought credit the answer is `PROVIDER_COST_BUDGET_EXCEEDED` before the vendor is called.
- **Current state:** to be checked live before credit billing is switched on.
- **History:** 2026-12-25 recorded.

### REQ-MEDIA-006

- **Statement:** One request makes its media once. A video, picture or file that was made stays in the reply, even when the model then fails or says nothing.
- **Why:** making it again costs money and the user would never see the first one.
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** after something was made, the turn keeps the cards and says so; it is not answered again on another model. When nothing was made the turn may still fail over.
- **Current state:** built; live from the release that carries it ([chat guide](../04-backend/service-guide-chat.md)).
- **History:** 2026-12-25 recorded.

### REQ-CONNECT-005

- **Statement:** A message that names an app attached to it is work for that app. It starts no image or file maker.
- **Why:** asking a drawing app for a diagram must not start a billed picture.
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** the app is used and no media tool is offered; a maker the user picked by hand still runs; a word that only appears inside another request does not count as the app name.
- **Current state:** built; live from the release that carries it ([event flow map](../../context/event-flow-map.md)).
- **History:** 2026-12-25 recorded.

### REQ-PLAN-BUY-001

- **Statement:** A customer holds one paid plan at a time. With paid time left no second purchase is taken; after the period ends, grace days included, the same or another plan can be bought.
- **Why:** nobody pays twice for the same days; grace is access, not paid time.
- **Status:** current · **Priority:** high
- **Source:** lead decision, 2026-12-25.
- **Acceptance:** a second purchase is refused before any money is taken; in grace the new period starts at the payment.
- **Current state:** built; live from the release that carries it ([payment guide](../04-backend/service-guide-payment.md)).
- **History:** 2026-12-25 recorded.

## Orders of 27 to 30 December 2026 (added 2026-12-30)

### REQ-AGENT-005

- **Statement:** The Autonomous Scoped approval mode is merged into Auto. The safety limits stay as they were; nothing widens.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-29.
- **Current state:** built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-AGENT-006

- **Statement:** The agent chooses by itself when a web search is needed; that is the default setting.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-29.
- **Current state:** built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-AGENT-007

- **Statement:** The request helper and the file and media creation tools are on by default.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-29.
- **Current state:** helper built ([ADR-334](../13-adr/adr-334-a-coding-runs-first-turn-gets-request-notes.md)); creation default built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-AGENT-008

- **Statement:** Media that costs money (pictures, sound, video) is confirmed first, even with permissions bypassed. Ordinary files need no question.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-30.
- **Current state:** built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-AGENT-009

- **Statement:** In the Auto level a search runs unasked. The two careful levels still ask first. Only searching is meant here; reading a page behaves as before.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-30.
- **Current state:** built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-AGENT-010

- **Statement:** Having the automatic setting on changes nothing by itself. Writes are confirmed once web text has really entered the conversation.
- **Status:** current · **Priority:** high
- **Source:** owner answer, 2026-12-30.
- **Current state:** built in the coding agent repository (releases 1.177.0 to 1.179.0 by its changelog; this repository pinned 1.174.0 at the time of writing). Not re-tested in this pass.
- **History:** 2026-12-30 recorded.

### REQ-ROUTE-002

- **Statement:** The two speed choices must change the run: one favours quick low-cost models, the other slower capable ones. A hand-picked model stays.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-29.
- **Current state:** built ([ADR-335](../13-adr/adr-335-speed-modes-rank-by-catalog-price-with-a-ceiling.md)).
- **History:** 2026-12-30 recorded.

### REQ-WATCH-001

- **Statement:** An alert says whether the attack succeeded, failed or cannot be proven, and a successful one is never hidden by a missing outcome.
- **Status:** current · **Priority:** high
- **Source:** _inferred_ from the commits of 2026-12-28 and 29; the owner's wording was not recorded.
- **Current state:** built ([ADR-278](../13-adr/adr-278-watchdog-attack-outcome-and-grouping.md)).
- **History:** 2026-12-30 recorded.

### REQ-WATCH-002

- **Statement:** The accounts and devices behind a blocked attacking address are blocked too, for a limited time.
- **Status:** current · **Priority:** high
- **Source:** _inferred_ from the commits of 2026-12-28 and 29; the owner's wording was not recorded.
- **Current state:** built ([ADR-282](../13-adr/adr-282-watchdog-blocks-confirmed-attackers-for-a-day-and-ai-only-advises.md), [ADR-233](../13-adr/adr-233-abuse-auto-suspension-and-token-hardening.md)).
- **History:** 2026-12-30 recorded.

### REQ-WATCH-003

- **Statement:** Our own work is labelled by a signed short-lived pass and never hidden.
- **Status:** current · **Priority:** high
- **Source:** _inferred_ from the commits of 2026-12-28 and 29; the owner's wording was not recorded.
- **Current state:** built ([ADR-332](../13-adr/adr-332-our-own-work-is-named-by-a-signed-short-lived-pass.md)).
- **History:** 2026-12-30 recorded.

### REQ-WATCH-004

- **Statement:** A high alert can keep a small snapshot of the log lines around it.
- **Status:** current · **Priority:** high
- **Source:** _inferred_ from the commits of 2026-12-28 and 29; the owner's wording was not recorded.
- **Current state:** built, off until an admin turns it on ([ADR-333](../13-adr/adr-333-an-alert-keeps-a-small-snapshot-of-the-log-lines-around-it.md)). Not proven on a running stack.
- **History:** 2026-12-30 recorded.

## Orders of 30 December 2026, later the same day (added 2026-12-30)

State was read against `main` at `4270b16caf`. "Not built there" says nothing about work not yet committed.
Spend and price figures are left out of this register on purpose.

### REQ-AGENT-011

- **Statement:** A run costs and thinks as little as possible unless the user raises it: the lowest effort level is the default. Higher levels (Medium, High, Ultra, Max) reach the model only when chosen, on every chat surface of the web app ([rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md)) and in the coding agent.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-30.
- **Current state:** built: a pick reaches the model ([ADR-340](../13-adr/adr-340-effort-reaches-the-model.md)) and the server sends the lowest level when nobody picked ([ADR-358](../13-adr/adr-358-a-call-nobody-picked-an-effort-for-gets-the-lowest.md)). Not proven on a running stack.
- **History:** 2026-12-30 recorded. 2026-12-31 the default really sent.

### REQ-AGENT-012

- **Statement:** The ClawAI coding agent must not stop early. The list read from the owner's recording: it never stops, Enter sends, the bypass panel, the microphone, screenshots, file previews, helpers, and it obeys all instruction files. The fixes are made through the ClawAI agent itself. The owner gave this the highest priority.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-30.
- **Current state:** not verified in this pass; no item on the list is claimed fixed here.
- **History:** 2026-12-30 recorded.

### REQ-CHAT-007

- **Statement:** Agent answers show while they are written: a temporary preview. Billing does not change, the preview is hidden once a tool call starts, and a security review comes before it is switched on.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-30.
- **Current state:** not built at that commit: the answer arrives as one `model.delta` at the end ([backlog](../14-risk-debt/coding-agent-harness-backlog-2026-12-30.md)).
- **History:** 2026-12-30 recorded.

### REQ-QUOTA-009

- **Statement:** Fix the billing of Grok's hidden reasoning tokens and forgive what was missed in the past. One cheap paid call may prove it.
- **Status:** current · **Priority:** high
- **Source:** owner decision, 2026-12-30.
- **Current state:** not verified in this pass.
- **History:** 2026-12-30 recorded.

### REQ-QUOTA-010

- **Statement:** When a user presses Stop, the words that were shown are charged.
- **Status:** current · **Priority:** high
- **Source:** owner approval, 2026-12-30.
- **Current state:** related: [ADR-291](../13-adr/adr-291-a-stopped-or-timed-out-call-bills-only-what-the-provider-had.md). Which call path the approval was about is _Unknown - ask the owner and record the answer._
- **History:** 2026-12-30 recorded.

### REQ-ROUTE-003

- **Statement:** Kimi users are moved to GLM.
- **Status:** current · **Priority:** high
- **Source:** owner approval, 2026-12-30.
- **Current state:** built ([ADR-338](../13-adr/adr-338-a-retired-model-pick-moves-to-its-successor.md), [change record](../changes/2026-12-30-ollama-january-retirements.md)). Not run live.
- **History:** 2026-12-30 recorded.

### REQ-CONNECT-006

- **Statement:** Add the Brave search key and switch Brave on in production after tests. Spend little: mock first, test well.
- **Status:** current · **Priority:** high
- **Source:** owner approval, 2026-12-30.
- **Current state:** the Brave adapter constants exist in research-service. Whether the key is saved and Brave is on for the live site is _Unknown - ask the owner and record the answer._
- **History:** 2026-12-30 recorded.

### REQ-OPS-005

- **Statement:** Paid proof calls stay inside the owner's spend cap, use cheap models and never Claude.
- **Status:** current · **Priority:** critical
- **Source:** owner order, 2026-12-30.
- **Current state:** a working rule; no code enforces it.
- **History:** 2026-12-30 recorded.

### REQ-OPS-006

- **Statement:** The newest deep research instructions from the owner are private and take precedence over older ones. Their content is not recorded here.
- **Status:** current · **Priority:** critical
- **Source:** owner order, 2026-12-30.
- **Current state:** do not build from earlier deep research pricing or limit decisions, including ones recorded above, without asking the owner.
- **History:** 2026-12-30 recorded.

### REQ-DOCS-002

- **Statement:** Promotional videos go out on two video platforms at fixed daytime and night slots, in order. The owner's own draft is left alone, and a better short video is planned after the features.
- **Status:** current · **Priority:** medium
- **Source:** owner decisions, 2026-12-30 (the last of three slot orders that day).
- **Current state:** publishing is done outside this repository; whether every slot was scheduled is not verified here.
- **History:** 2026-12-30 recorded.

### REQ-PRICE-002

- **Statement:** While the product is being tuned, every public pricing, Deep research, terms and refund surface and the
  in-app plan and pricing screens say that prices and limits are not final, may go up or down because they depend on
  outside services and usage, and that suggestions are welcome. It reads as a stage of the product, never as the Free
  trial plan, removes no existing promise, is worded once for all 13 languages and one admin setting hides it everywhere.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-30.
- **Current state:** built ([ADR-342](../13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md)); not yet
  checked on a running deployment.
- **History:** 2026-12-30 recorded.

### REQ-PRICE-003

- **Statement:** Before paying for Deep research a person can read, in all 13 languages, that cancelling charges what was
  already used, that cancelling is not compensated and what was charged is never returned, that once more than the
  full-price share of the job itself, or of an option, is used its full price is charged, finished or cancelled, and that a finished report which delivered more than
  the success share of its planned work is not refunded. The shares shown are the admin settings, so changing them
  changes every page with no code change. Until the price switch the same places say only what is true today: a cancel
  after searching started does not undo the charge or the count.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-30.
- **Current state:** built; the percentages are silent until the price switch
  ([ADR-342](../13-adr/adr-342-one-admin-switch-shows-the-testing-phase-notice.md)).
- **History:** 2026-12-30 recorded. 2026-12-31: success share published, today's cancel sentence added, rules added to
  the paid start boxes and the in-app Deep research screens. 2026-12-31: owner extended the full price to the job itself
  and to a cancel, options included; a failure of ours never decides it.

### REQ-OPS-007

- **Statement:** Every big task is cut into slices run by many sub-agents in parallel, without the owner asking again: one
  orchestrator model splits, reviews, merges and commits; at least 3 to 4 agents per big feature; Haiku reads, Sonnet
  normal, Opus hard; medium effort unless the owner says otherwise; a finished agent is replaced by the next slice. Test
  and validation rounds beyond a few checks are split the same way, mock first.
- **Status:** current · **Priority:** high
- **Source:** owner orders, 2026-12-30 and 2026-12-31.
- **Current state:** written in [rule 48](../../rules/48-lint-and-test-only-what-changed.md#parallel-slices); no automated check.
  The orders also named Haiku for test runs; [rule 64](../../rules/64-subagent-model-selection.md) keeps QA off Haiku.
- **History:** 2026-12-30 and 2026-12-31 recorded.

## Orders of 31 December 2026 (added 2026-12-31)

### REQ-PRICE-004

- **Statement:** Hidden thinking tokens are paid by the user, on every provider.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** built ([ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)).
- **History:** 2026-12-31 recorded.

### REQ-PRICE-005

- **Statement:** Bought credit opens a model outside the plan's classes only when it covers, by itself, about 1M tokens of that model (the same admin threshold as plans). A tiny top-up does not.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** built, the rule is off by default ([change record](../changes/2026-12-31-ui-round-and-retest-fixes.md)).
- **History:** 2026-12-31 recorded.

### REQ-CHAT-008

- **Statement:** An answer may show small pictures from the web pages it used, enlarged in place with download allowed. Pictures that look copyrighted or watermarked are skipped, and every byte is scanned first.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** built, switched off ([ADR-359](../13-adr/adr-359-picture-cards-are-our-own-checked-copies.md)).
- **History:** 2026-12-31 recorded.

### REQ-UI-001

- **Statement:** The phone and tablet bottom bar follows the side menu's order for each user type. Chat is first and fixed, More is last and fixed, only the items between them swipe, and the bar opens at its start.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** order and fixed ends built ([chat surface layout](../05-frontend/chat-surface-layout.md)); opening at its start is not confirmed as released.
- **History:** 2026-12-31 recorded.

### REQ-ABUSE-001

- **Statement:** Accounts that reuse a device or address stay blocked from free use, with no free basic chat; the Billing page words it correctly.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** built ([sign-up abuse defences](../05-frontend/sign-up-abuse-defences.md)).
- **History:** 2026-12-31 recorded.

### REQ-AGENT-013

- **Statement:** In Bypass mode the coding agent asks only before critical actions (destructive or administrator ones, and paid media), with no extra prompts for ordinary commands.
- **Status:** current · **Priority:** high
- **Source:** owner order, 2026-12-31.
- **Current state:** shipped from the coding agent repository.
- **History:** 2026-12-31 recorded.

## Dropped or parked by the owner: do not propose again

| Date       | What                                                      | Decision                                                    |
| ---------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| 2026-12-10 | Work on local models (local runtimes and downloads)       | Parked. Existing code stays; no listing, fixing or testing  |
| 2026-12-10 | A second server and redundancy                            | Dropped: it needs another machine                           |
| 2026-12-12 | A native speaker's read of the admin settings text        | Dropped                                                     |
| 2026-12-12 | A notification to a member promoted to organisation owner | Dropped                                                     |
| 2026-12-22 | Publishing Highlight clips to Instagram and Facebook      | Put off, so scheduling ships first. YouTube and TikTok only |
| 2026-12-24 | Coding agent: cloud, triggers, runners, mobile, IDE apps  | Later phase; not counted as remaining work                  |
