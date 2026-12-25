# Research engine: marketing screenshots and video

The public page is the narrated-research capability page,
`/features/narrated-research-and-web-crawling` (rule 66 for the research engine, ADR-223/224/225). It shows
`public/marketing/app/chat-research-rounds.webp` (1440x770: cropped above the composer, which shows a credit balance) and the existing `chat-research.webp`.

## How to retake `chat-research-rounds.png`

1. Run the local stack and sign in as a test account whose plan includes research (never a real person's account).
2. In a new chat with research on **Automatic**, ask a question that needs several rounds, for example
   "Is intermittent fasting safe for people with heart disease? Compare recent studies and cite sources."
3. Wait for the answer, open **How I worked on this**, and scroll so the search lines (queries, languages, source
   types) and the start of the cited answer are both visible.
4. Capture at a 1440x900 viewport. Hide the PWA install button before the shot.
5. Never show a real person's email, a token or a private chat.

## Demo video

`public/marketing/videos/research-rounds.mp4` (with its poster) records the same flow, sped up, with a text summary
on the page. Re-record it with the same account and question when the work log changes.

## What the page may claim (checked 2026-11-30 against committed code)

There is one research page. Update it; never add a second. Copy: `NARRATED_RESEARCH` in
`apps/claw-frontend/src/constants/features-flagship-content/<locale>.constants.ts`. Review date:
`FEATURES_RESEARCH_REVIEW_DATE` (move it only after re-checking this table).
`research-feature-page.test.ts` pins the sections in 13 locales and rejects speech-to-text and guaranteed-truth
wording. Retake screenshots on a quiet PC, then run `node scripts/qa/live-research-page.mjs` (headless).

| Section id                          | Evidence                                                                                                    | Limit the copy must respect                                                                                                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `it-searches-for-what-you-mean`     | ADR-226: `research-conversation.utility.ts`, `researchMemories`, `lookupResearch`                           | History is size-bounded; memory is skipped when off; a lookup needs the council's verdict                                                                                                                                |
| `only-links-with-proof`             | ADR-239: `research-url-provenance.utility.ts` (`isProvenAddress`)                                           | The stricter list is the planner's; `web_fetch` also counts what its model was given                                                                                                                                     |
| `research-in-rounds`                | ADR-223 and ADR-224: `RESEARCH_MAX_ROUNDS = 3`, `RESEARCH_ROUNDS_BUDGET_MS`                                 | Up to three rounds within a fixed research time budget; chat Auto research only                                                                                                                                          |
| `more-than-a-web-search`            | ADR-225: `platform-seed.constants.ts`                                                                       | Public pages and key-free public APIs only                                                                                                                                                                               |
| `evidence-you-can-trace`            | ADR-224: `research_sources`, `THREAD_MEMORY_WINDOW_MS`, the untrusted fence                                 | The 24-hour reuse is per chat                                                                                                                                                                                            |
| `how-sources-are-checked`           | ADR-243: `modules/validation/`; notes reach the model through `formatResearchBlock`                         | Figure claims only; no cross-language comparison; no screen shows scores or statuses; Compare and lab prompts get no notes; a status is never about truth                                                                |
| `captions-and-further-links`        | ADR-243: `media-research.constants.ts` (`CAPTION_MIN_DEPTH`, 2 files; `FRONTIER_MIN_DEPTH`)                 | Research's own reader: page-published VTT/SRT only, never YouTube, no speech-to-text (platform links in chat are ADR-271, `/features/links-in-chat`); links stay inside the page budget (captions are extra fetch units) |
| `when-the-model-asks-for-more`      | ADR-244: `surface-promised-search.manager.ts` (`webAllowed`), `offerModelResearch`, `vetModelResearchQuery` | One extra search per answer; never with research off, without the plan or on local-only turns; not the coding agent or Consensus synthesis                                                                               |
| `where-the-deeper-research-applies` | ADR-224 and ADR-239: Compare and the labs call `needsWeb` only                                              | Rewrite only when the labs really get rounds                                                                                                                                                                             |

Not on the page on purpose: Google by name (ADR-228 needs an operator's key), platform counts, depth
levels above 3, prices and per-plan allowances.
