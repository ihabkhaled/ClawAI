# Flagship Features

> **Canonical home for the flagship list.** The positioning these flagships serve
> — "Every AI, one workspace" — is canonical in
> [product-vision.md](../01-executive-context/product-vision.md); why it changed is
> [ADR-126](../13-adr/adr-126-every-ai-one-workspace-positioning.md). The README,
> the wiki and the marketing site link here rather than keeping their own list.
>
> **Audited against the code on 2026-09-26** (main at `0dd790060`, release
> v1.141.0). Every row names the wired code that runs it. Status:
> **Shipped** — wired end to end, with a caller; **Partial** — shipped with a
> limit the copy must respect; **Gap** — not built, never claimed. Commit subjects
> were used only as leads.
>
> Prices, allowances and plan limits are not restated here; they live in
> [`docs/business/`](../business/README.md) and the plan catalog.

**A new flagship ships with its public marketing page, in the same change** ([rule 66](../../rules/66-every-flagship-feature-ships-a-public-marketing-page.md), [skill](../../skills/ship-a-feature-marketing-page.md)). A row is added here with its evidence when the page goes live.

The older, broader list is the [feature catalog](feature-catalog.md) (last
reviewed 2026-04-11) and the per-feature [feature inventory](feature-inventory.md).

---

## The four pillars

| Pillar                      | What it means                                                                      | Flagships                    |
| --------------------------- | ---------------------------------------------------------------------------------- | ---------------------------- |
| **One workspace**           | Every model, and everything around a model — it sees, hears, researches and builds | 1–8, 10                      |
| **Pay as you go**           | Credit metered per use, shown in the visitor's currency                            | 9                            |
| **Bring your team**         | Admin-managed users, roles, plan grants, usage, and governed coding agents         | 11, 12 (with the gaps below) |
| **Local-first and private** | Run the whole stack on your own hardware, with local models and retention controls | 13, 14, 15                   |

---

## 1. Multimodal AI — Shipped

| Capability                                                                             | Evidence                                                                                                                           | Limits the copy must respect                       |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Voice and video notes recorded in chat, with a consent step                            | `apps/claw-frontend/src/components/chat/voice-video-recorder.tsx`, `media-recording-consent-dialog.tsx`                            | —                                                  |
| Resumable chunked upload                                                               | `apps/claw-file-service/.../managers/chunked-upload.manager.ts`                                                                    | Files over 4 MB go in chunks; a session lasts 24 h |
| Transcription through a queue, routed to a model that can listen                       | `apps/claw-file-service/.../managers/transcription.manager.ts` (RabbitMQ `FILE_TRANSCRIBE_*`)                                      | OpenAI and Gemini adapters; audio capped at 12 MB  |
| Helper vision: a vision model describes an image for a text-only model                 | `apps/claw-chat-service/.../managers/vision-helper.manager.ts`                                                                     | Paid plans only                                    |
| Per-model modality routing; AUTO ranks by modality fit                                 | `apps/claw-routing-service/.../utilities/modality-fit.utility.ts`, `cloud-router-candidates.utility.ts`                            | —                                                  |
| Videos reach every model (probe, transcribe, key frames)                               | `apps/claw-file-service/.../managers/video-processing.manager.ts`, `apps/claw-chat-service/.../managers/video-delivery.manager.ts` | Video length is plan-gated                         |
| An attachment sent with no text is answered, in chat and every lab                     | `apps/claw-chat-service/.../utilities/attachment-only-turn.utility.ts`                                                             | —                                                  |
| Media features are plan-gated where they execute; transcription and vision are metered | ADR-122; `transcription-meter.manager.ts`                                                                                          | —                                                  |

Decisions: [ADR-120](../13-adr/adr-120-clawai-owns-multimodal-orchestration.md),
[ADR-122](../13-adr/adr-122-media-features-plan-gated-at-the-executing-service.md).

### Links in chat (2026-12-04) - Built, not deployed

| Capability                                                                                                                       | Evidence                                                                                                                                       | Limits the copy must respect                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A public video, post or picture link on a registry platform is read (title, uploader, description, captions)                     | live-service `modules/media-links`; chat `media-link.manager.ts`; [ADR-271](../13-adr/adr-271-chat-reads-and-watches-public-platform-links.md) | Public only, no cookies or sign-in; platforms may block; never name a platform count or promise every platform; at most 2 pasted links |
| A model decides whether to download and watch; the file goes through the uploaded-video pipeline                                 | `media-watch-decision.utility.ts`                                                                                                              | User's credit and plan video length, at most 30 minutes, 480p, 50 MB; nothing on a failed decision or a local-only turn                |
| Videos found by chat's own web search are read, one per message watched                                                          | `MEDIA_LINK_MAX_SEARCH_WATCHED`                                                                                                                | Not the coding agent, not the `web_search` tool                                                                                        |
| A post without video: one picture                                                                                                | live-service `media-link-image.manager.ts`                                                                                                     | One picture per post; no video carousels; X photo posts are text only                                                                  |
| A public post, thread or page on many platforms is read as text (author, date, text, up to 20 comments); a block is said plainly | research-service `modules/platform-content`; [ADR-275](../13-adr/adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md)      | Public only, no sign-in; some platforms return only metadata or are blocked; never name a platform count; chat caller not yet verified |

Public page: `/features/links-in-chat` (rule 66), linked from the footer, the features hub, the homepage, pricing and the
multimodal and research pages. The feature is not deployed. The page shows two real screenshots; one needs a retake and
a demo video is pending: [retake guide](../features/links-in-chat/marketing-screenshots.md).

## 2. Files from chat — Shipped, file studio built and not deployed

Creating files, exports and the daily AI-file count are live. The last three rows are the **file studio** (2026-12-22): in the code, not yet
deployed or tested end to end ([QA record](../qa-evidence/2026-12-22-file-studio.md)). What it does and does not do:
[product specification](file-generation-spec.md).

| Capability                                                                                                              | Evidence                                                                                                            | Limits                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The AI writes PDF (typeset by Typst), Word, Excel, PowerPoint and Zip bundles — plus CSV, HTML, Markdown, text and JSON | `apps/claw-file-generation-service/src/modules/file-generation/adapters/`                                           | Spreadsheet cells never run as formulas                                                                 |
| The AI names its files from its own title, in any language                                                              | `utilities/file-identity.utility.ts`                                                                                | —                                                                                                       |
| Daily AI-file allowance per plan, refused before the model writes                                                       | `chat-execution.manager.ts` → auth `features/reserve`                                                               | Numbers in `docs/business/plan-allowances.md`; exports never count                                      |
| Download any answer as MD, TXT, HTML, DOCX, PDF, XLSX, PPTX or ZIP with no model call                                   | `apps/claw-frontend/src/components/chat/answer-export-menu.tsx`                                                     | —                                                                                                       |
| Convert and edit a file from a short request in chat: data, pictures, short audio and video, PDF pages, scans, archives | `packages/shared-types/src/file/matrix/` (the one table of supported work), `apps/claw-convert-worker/src/engines/` | No Office to PDF with layout; video 60 s, audio 5 min, scans 20 pages by default (`convert.*` settings) |
| Whole-file work: translate, compare, fill a template per row, pictures to a short video                                 | `apps/claw-chat-service/src/modules/file-turn/`, `apps/claw-convert-worker/src/engines/`                            | A translated PDF does not keep its layout                                                               |
| Email a file to yourself or save it to your own Google Drive, after a click                                             | `apps/claw-frontend/src/components/chat/file-send-card.tsx`, workspace-service `delivery.settings.ts`               | Own address or own connection only; email needs SMTP settings                                           |

Public page: `/features/files-from-chat` (13 locales). Its claims and numbers are tested against the capability table and the
setting defaults; feature screenshots and a demo video are still missing
([capture guide](../features/files-from-chat/marketing-screenshots.md)).

Decisions: [ADR-105](../13-adr/adr-105-answer-export-through-the-file-pipeline.md),
[ADR-107](../13-adr/adr-107-one-markdown-parser-typst-pdf.md),
[ADR-108](../13-adr/adr-108-spreadsheets-decks-and-bundles.md),
[ADR-109](../13-adr/adr-109-ai-names-its-files.md),
[ADR-110](../13-adr/adr-110-daily-ai-file-allowance.md),
[ADR-111](../13-adr/adr-111-file-writer-hardening-from-the-model-matrix.md).

## 3. Smart attachments — Shipped

| Capability                                                                                            | Evidence                                                                                                 | Limits                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Archives expand as a tree: ZIP, 7z, RAR/RAR5, TAR, GZIP, BZIP2, XZ                                    | `apps/claw-file-service/src/common/utilities/seven-zip.utility.ts` (7-Zip WASM; ZIP via node-stream-zip) | —                                                                                                                |
| Password-protected archive: retry the password in the chat                                            | `file-archive.controller.ts` `POST :id/archive-password`; `archive-attachment-card.tsx`                  | 3 attempts                                                                                                       |
| Ask in chat to open an archive (ZIP, 7z, RAR, TAR, GZIP) and get its files back as ZIP or 7z, AES-256 | `archive-turn.manager.ts`; `archive-operation.service.ts` (ADR-312)                                      | No RAR output; ZIP password ASCII only; in Compare, Consensus and the labs only once the file studio is deployed |
| Drop files anywhere on the chat panel; send with no text                                              | `apps/claw-frontend/src/components/chat/chat-panel-dropzone.tsx`                                         | —                                                                                                                |
| Owner-only downloads that expire after an hour                                                        | `FileGenerationOwnerGuard`, `FILE_ASSET_TTL_MS`                                                          | **AI-generated files only**, not uploads; an expired file can be rebuilt                                         |
| Every upload is virus-scanned (ClamAV) and refused if the scanner is down                             | `FilesService.runSecurityChecks` → `ClamavClient.scan`                                                   | Production refuses to boot with `CLAMAV_ENABLED=false` (ADR-262)                                                 |

Decisions: [ADR-104](../13-adr/adr-104-expiring-owner-only-file-downloads.md),
[ADR-114](../13-adr/adr-114-seven-zip-wasm-for-every-archive-format.md).

## 4. Narrated AI research and crawling — Shipped

| Capability                                                                                                                                                                                 | Evidence                                                                                           | Limits                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An AI plans each turn's web work and narrates every step; the log survives a refresh                                                                                                       | `apps/claw-chat-service/.../services/research-gate.service.ts`, `research-orchestrator.manager.ts` | —                                                                                                                                                                                         |
| Every URL in a message is opened, not searched                                                                                                                                             | `detectPromptUrls`                                                                                 | Up to 10 URLs per message                                                                                                                                                                 |
| Site crawl                                                                                                                                                                                 | `apps/claw-research-service/.../site-crawl.manager.ts`                                             | Hard ceiling 200 pages; default 20                                                                                                                                                        |
| Fetch escalation: official API → plain HTTP → TLS impersonation → headless browser → Crawl4AI → FlareSolverr → Firecrawl → reader proxy → archive snapshot                                 | `apps/claw-research-service/src/modules/fetch/constants/fetch-strategy.constants.ts`               | The three sidecars are **off by default** (compose profile + admin switch)                                                                                                                |
| robots.txt is respected — a Disallow refuses the fetch                                                                                                                                     | `RobotsPolicyService` in `fetch.service.ts`                                                        | —                                                                                                                                                                                         |
| Every configured search provider is queried and merged                                                                                                                                     | `search-execution.service.ts`                                                                      | Brave, Exa, Firecrawl, Ollama web, SearXNG, SerpAPI, Tavily — as configured                                                                                                               |
| A council of models votes on need, depth, languages, sub-questions and source kinds ([ADR-223](../13-adr/adr-223-harness-council-decides-research.md))                                     | `harness-council.service.ts`; admin: Smart router → Assistant models                               | Depth is capped per plan ([ADR-248](../13-adr/adr-248-research-bounds-are-enforced-where-the-run-happens.md)); labs and Compare ask the same gate for Auto, without voted depth or rounds |
| Multi-query, multi-round research with a gap check; Stop ends research and the answer ([ADR-224](../13-adr/adr-224-evidence-store-multi-query-and-research-rounds.md))                     | `research-orchestrator.manager.ts`, research-service `multi-query-search.manager.ts`               | At most 3 rounds, a round starts only with 20 s of 60 s left; main chat Auto research                                                                                                     |
| Evidence store with provenance, 24 h reuse within a thread, syndicated-copy removal, web text fenced as untrusted                                                                          | `research_sources`; `untrusted-fence.utility.ts`                                                   | 30-day retention                                                                                                                                                                          |
| Source registry: nine free official APIs and site-scoped news, official and community search ([ADR-225](../13-adr/adr-225-research-platform-registry.md))                                  | `modules/platforms/`; admin page `/research/platforms`                                             | Public pages and APIs only; Semantic Scholar rate-limits its free pool                                                                                                                    |
| Research plans from the whole chat and saved memories; exact-text lookups ([ADR-226](../13-adr/adr-226-every-turn-sees-the-users-whole-context.md))                                        | `research-conversation.utility.ts`, `harness-council.utility.ts`                                   | Bounded history; memory is left out when it is off for the chat                                                                                                                           |
| Only an address with proof from outside the model is opened; a model decides whether to research ([ADR-239](../13-adr/adr-239-code-decides-which-addresses-research-may-open.md))          | `research-url-provenance.utility.ts`, `research-plan.utility.ts`                                   | Chat planner and `web_fetch`; research-service routes for other clients cannot know who wrote a URL                                                                                       |
| Copies counted once, source scores with reasons, statuses on figure claims, published captions, cross-site links ([ADR-243](../13-adr/adr-243-research-validation-and-media.md))           | research-service `modules/validation/`                                                             | A status is never about truth; scores and statuses are not on screen; no speech-to-text                                                                                                   |
| A model may ask for one more search; labs finish a promised one; Thread roles can reopen research ([ADR-244](../13-adr/adr-244-model-requested-research-is-bounded-and-vetted-by-code.md)) | `surface-promised-search.manager.ts`                                                               | Never with research off, without the plan or local-only; not Runtime V2 or Consensus synthesis                                                                                            |
| Public page `/features/narrated-research-and-web-crawling`, 13 locales (rule 66)                                                                                                           | `features-flagship-content/`, [claim map](../features/research-engine/marketing-screenshots.md)    | Claims no speech-to-text and no guaranteed truth                                                                                                                                          |

Decisions: [ADR-091](../13-adr/adr-091-user-urls-are-opened-not-searched.md),
[ADR-092](../13-adr/adr-092-site-crawl-reuses-fetchservice-no-new-fetch-path.md),
[ADR-098](../13-adr/adr-098-auto-research-is-an-ai-driven-narrated-loop.md),
[ADR-121](../13-adr/adr-121-pluggable-fetch-strategy-layer.md).

## 5. Orchestration labs — Shipped

Ten orchestration modes: **Compare** plus nine labs — Consensus, Escalation,
Repair, Decompose, Best-of-N, Verify, Pipeline, Cost Ensemble, Role Pack.

| Capability                                                                          | Evidence                                                          | Limits                                                                      |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Compare 2–5 models; a judge ranks every lane in one comparative call                | `compare-judge.manager.ts`, `parallel-execution.manager.ts`       | —                                                                           |
| Consensus, escalation and the other labs                                            | `consensus-execution.manager.ts`, `escalation-chain.manager.ts`   | Which labs a plan unlocks is in the plan catalog                            |
| Every lab takes attached files and research, with the same context a chat turn gets | `ChatContextGatewayManager`; each lab calls the research enricher | Labs **read** files; writing files is a routing-mode feature, not a lab one |

Decisions: [ADR-116](../13-adr/adr-116-comparative-judge-for-compare.md),
[ADR-118](../13-adr/adr-118-orchestration-lanes-share-grounding-not-just-evidence.md).

## 6. Conversation power tools — Shipped

| Capability                                                                                                        | Evidence                                                                                                                                                   | Limits                                                                                            |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Branch a conversation from any message, with lineage (source link + branches list)                                | `chat-threads.controller.ts` `POST :id/branch`, `GET :id/lineage`; `message-branch-action.tsx`, `thread-lineage-bar.tsx` (ADR-130)                         | No merge-back; lineage lists ≤50 direct branches; branches made before 2026-09-29 have no lineage |
| Quote a selection from any message into the next question                                                         | `quote-fields.dto.ts` `quotes` on `POST /chat-messages`; `selection-quote-button.tsx`, `composer-quote-chips.tsx` (ADR-131)                                | Messages only (not citations, files or reports yet); at most 3 quotes of 2,000 chars              |
| Try an answer again with another model or AUTO; edit a question in a new branch                                   | `regenerate-message.dto.ts`, `branch-thread.dto.ts` `cut`; `regenerate-with-model.tsx`, `use-edit-in-branch.ts` (ADR-132)                                  | Edit-in-branch prefills the question and does not send; no send-to-lab or continue yet            |
| Inline citations: `[n]` in a researched answer opens its source                                                   | `stored-citations.utility.ts`; `remark-citations.ts`, `citation-link.tsx` (ADR-133)                                                                        | Main chat only; answers before 2026-09-30 stay plain; only http(s) sources open                   |
| "Remember this / add it to my context": a model decides memory, pack or both, asks which pack, shows a saved card | `context-save-orchestrator.manager.ts`, `context-save-choice.service.ts`; memory-service `context-pack-chat.service.ts`; `context-save-card.tsx` (ADR-134) | Keyword fallback when no planner answers; memory type is changed on the Memory page               |
| Edit a prompt and rerun the thread from it                                                                        | `chat-messages.controller.ts` `POST :id/edit`                                                                                                              | Deletes the messages below, behind a warning                                                      |
| Find in a conversation and jump to the message; search across threads                                             | `use-in-thread-search.ts`, `use-jump-to-message.ts`, `use-global-thread-search.ts`                                                                         | —                                                                                                 |
| Export a whole conversation                                                                                       | `use-export-thread.ts`                                                                                                                                     | **Markdown only**; single answers export in 8 formats (flagship 2)                                |
| Cross-thread context, on by default, own threads only                                                             | `useCrossThreadContext @default(true)` in the chat schema                                                                                                  | Off per thread; [ADR-087](../13-adr/adr-087-cross-thread-retrieval.md) predates the default flip  |
| Prompt history with up and down                                                                                   | `use-rich-prompt-textarea.ts` `recallHistory`                                                                                                              | —                                                                                                 |
| Threads named from their opening sentence; model reasoning kept after the stream                                  | `derive-thread-title.utility.ts`; `message-reasoning-panel.tsx`                                                                                            | Title costs no tokens                                                                             |

## 7. Read aloud — Shipped

Metered, plan-gated text-to-speech that starts playing as the first segment is
ready and can be cancelled without charge. `message-speech.service.ts`,
`speech-job.manager.ts`, `speech-segments.utility.ts`. Voices: Grok, then
ElevenLabs through OpenRouter, then Gemini (the image-service speech list, see
section 21). An admin's own `TTS_VOICE` rows go before it; production had an old
Gemini-first list there until 2026-12-24, when it was emptied on the owner's order. [ADR-122](../13-adr/adr-122-media-features-plan-gated-at-the-executing-service.md).

## 8. Image generation and shared conversations — Shipped

| Capability                                                                                  | Evidence                                                         | Limits                                                                                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Generate images in chat: OpenAI, Gemini, xAI Grok, local Stable Diffusion WebUI and ComfyUI | `apps/claw-image-service/src/modules/image-generation/adapters/` | Metered and plan-gated; cancelable                                                                        |
| Shared conversation pages publish their images                                              | `chat-shares/adapters/share-asset.adapter.ts`                    | The share owns copies; an optional Cloud Vision scan decides ads and indexing, it never blocks publishing |

Decision: [ADR-075](../13-adr/adr-075-public-share-assets.md).

### Chat models make media (2026-11-01) - Shipped for normal chat and Compare

| Capability                                                                                                                                                                                | Evidence                                                                                                                                                                                           | Limits                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A tool-calling chat model (Grok, GPT, Gemini, ...) calls `generate_image`, `generate_video` or `generate_audio`; the media is made, handed back to the same model, which writes the reply | `apps/claw-chat-service/src/modules/chat-messages/managers/media-tool-loop.manager.ts`, `utilities/media-gateway.utility.ts`; [ADR-213](../13-adr/adr-213-chat-models-make-media-through-tools.md) | Normal chat and Compare lanes only; Consensus, Escalation, Best-of-N, Decompose, Pipeline, Cost-Ensemble, Role Pack, Repair, Verify, judge and critic keep the router redirect; no audio card in the thread yet |
| Audio generation: speech (first built with OpenAI and Gemini; the voice list is now Grok, ElevenLabs via OpenRouter, Gemini, see section 21) and music (Gemini Lyria)                     | `apps/claw-image-service/src/modules/audio-generation/`; [ADR-215](../13-adr/adr-215-audio-generation-speech-and-music.md)                                                                         | Only seeded-price models run (a model without a price row is refused)                                                                                                                                           |
| Media models typed in the catalog, kept out of text AUTO, priced by family                                                                                                                | `packages/shared-utilities/src/media-output-model/`; [ADR-214](../13-adr/adr-214-media-models-are-typed-and-priced-by-family.md)                                                                   | An unknown family is refused unpriced                                                                                                                                                                           |

Public page: `/features/chat-models-make-media` (rule 66). Screenshots and the demo video are pending, see
[the retake guide](../features/chat-models-make-media/marketing-screenshots.md).

## 9. Pay-as-you-go credit and local-currency display — Shipped

| Capability                                                                                                                                                                                  | Evidence                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Connector credit metered on 12 surfaces: chat, compare, judge, orchestration, image, file generation, coding agent, workspace action, routing, transcription, vision helper, text-to-speech | `packages/shared-types/src/enums/payg-surface.enum.ts`; `credit-reservation.manager.ts` |
| Prices shown in the visitor's currency; the charge settles separately                                                                                                                       | `apps/claw-payment-service/src/modules/display-fx/`; `currency-switcher.tsx`            |
| Monthly, quarterly, semiannual and yearly terms                                                                                                                                             | `packages/shared-types/src/enums/billing-interval.enum.ts`                              |

Numbers: [`docs/business/`](../business/README.md). Decisions:
[ADR-078](../13-adr/adr-078-payg-connector-credit.md),
[ADR-097](../13-adr/adr-097-display-fx-separate-from-settlement-fx.md).

## 10. Every provider, routed well — Shipped

| Capability                                                                                                                                                                                                                                                                                                                                        | Evidence                                                                                                                                       | Limits                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 22 usable providers: OpenAI, Anthropic, Google Gemini, DeepSeek, xAI Grok, Ollama and llama.cpp, plus 15 OpenAI-compatible presets — OpenRouter, Groq, Cerebras, SambaNova, DeepInfra, Fireworks, Together, Mistral, Moonshot (Kimi), Z.ai (GLM), Alibaba Model Studio (Qwen), Cloudflare Workers AI, Vercel AI Gateway, Perplexity Sonar, Cohere | `packages/shared-types/src/enums/connector-provider.enum.ts`; `packages/shared-utilities/src/connector-presets/connector-presets.constants.ts` | AWS Bedrock is in the enum but is **scaffolding** — do not list it |
| The public model catalog is the real one                                                                                                                                                                                                                                                                                                          | `public-model-catalog.controller.ts`; `apps/claw-frontend/src/lib/models/public-models-api.ts`                                                 | —                                                                  |
| AUTO routing aware of modality and context window                                                                                                                                                                                                                                                                                                 | `modality-fit.utility.ts`; ADR-100                                                                                                             | —                                                                  |
| A provider whose account is out of credit is skipped fleet-wide (shared breaker), visible to admins on `/connectors`                                                                                                                                                                                                                              | `provider-breaker.store.ts`, `provider-breaker-admin.controller.ts`                                                                            | Key-credit preflight is OpenRouter only                            |

Decisions: [ADR-100](../13-adr/adr-100-router-candidates-and-per-model-context-fit.md),
[ADR-117](../13-adr/adr-117-connector-presets-one-registry-generic-adapter.md),
[ADR-124](../13-adr/adr-124-provider-key-credit-preflight-and-one-retry.md),
[ADR-125](../13-adr/adr-125-provider-refusals-recover-at-the-chokepoint.md).

## 11. Coding Agent for VS Code — Shipped (client in a separate repository)

The extension lives in its own repository, mounted as the `apps/claw-coding-agent`
submodule, and ships as a VSIX. Server side, verified here: browser-approved PKCE
sign-in (`vscode-authorization.controller.ts`), agent conversations kept apart
from the user's own, the shared context gateway, and an organisation policy that
can only narrow what the agent may do (`fleet.controller.ts` `GET
agent/organizations/policy/effective`). Organisation policy is **API only** — no
admin UI. Client-side behaviour (for example run recovery after a restart) is
documented in the extension repository, not verified from this one.
See [Coding Agent](../../wiki/Coding-Agent.md).

Extension 1.170.0 (from its changelog, not verified from this repository): redesigned chat panel, activity timeline
with a live task list, and a Bypass permissions mode. Public page: `/coding-agent`, screenshots per
[the retake guide](../features/coding-agent/marketing-screenshots.md).

## 12. Teams and administration — Partial

| Capability                                                                       | Status  | Evidence                                                                                               |
| -------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| Admins create, activate, deactivate and re-role users; temporary passwords       | Shipped | `apps/claw-auth-service/src/modules/users/controllers/users.controller.ts`                             |
| Super-administrator with escalation guards                                       | Shipped | ADR-073                                                                                                |
| Plan grants with a duration (1–60 months) and a required reason                  | Shipped | `plans.controller.ts`; `plan-grant.constants.ts`                                                       |
| Per-user usage and subscription statistics                                       | Shipped | `admin-user-statistics.controller.ts`                                                                  |
| Roles and a permission matrix; pages gated by permission                         | Shipped | `roles.controller.ts`; `permission-matrix.tsx`; system roles Administrator and User, plus custom roles |
| Share a conversation by public link; share context packs at workspace visibility | Shipped | ADR-075, ADR-036                                                                                       |

**Gaps — never claim these:**

| Not built                                                             | What exists instead                                                                    |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **SSO** (SAML/OIDC sign-in to the web app)                            | A SAML callback in the coding-agent fleet module that creates no session and has no UI |
| **A multi-member team account** — seats, shared billing, pooled usage | Each user has their own plan and quota; the Team plan is a larger per-user tier        |
| **An admin UI for organisation policy**                               | The fleet API only                                                                     |

These are tracked as REQ-POS-005 and REQ-POS-006 in the
[requirements register](requirements-register.md).

## 13. Observability — Shipped (admin-facing)

| Capability                                                          | Evidence                                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Status page with component uptime and incidents, for admins         | `status-page.controller.ts`; `apps/claw-frontend/src/app/(portal)/observability/page.tsx` |
| Grafana behind the admin session; Prometheus keeps 30 days          | ADR-113, ADR-115                                                                          |
| Every container's log in one store; read-only ops tokens (API only) | ADR-101, ADR-102                                                                          |
| Health fan-out covers ClamAV and the scraper sidecars               | `health.constants.ts` `DEPENDENCY_PROBES`                                                 |

The status page is **not public**.

## 14. Local-first and privacy — Shipped

| Capability                                                                                      | Evidence                                                                  | Limits                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------- |
| Local models through Ollama and llama.cpp                                                       | `apps/claw-ollama-service`, `apps/claw-llamacpp-service`                  | llama.cpp keeps one model resident            |
| Local image generation (Stable Diffusion WebUI, ComfyUI)                                        | `stable-diffusion.adapter.ts`, `image-execution.manager.ts`               | —                                             |
| The whole stack on your own hardware, GPU overlay picked automatically                          | `scripts/claw.sh`                                                         | Local AI is **off by default** (`--local-ai`) |
| File retention sweeps; memory pause, retention and redaction controls; memory export and import | `file-retention-sweeper.manager.ts`; `MemoryPreference`; ADR-034, ADR-053 | —                                             |

## 15. Reliability — Shipped

| Capability                                                                                           | Evidence                                            | Limits                                                                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| chat-service scales horizontally; any replica serves any stream (Redis pub/sub plus a replay buffer) | `chat-stream-bus.service.ts`; ADR-077               | Replicas default to 1                                                           |
| A dropped stream resumes from `Last-Event-ID`                                                        | `chat-stream.controller.ts`                         | Replay holds the last 100 frames and says so when older ones are gone (ADR-287) |
| Stop works across replicas                                                                           | `stream-cancellation.service.ts`                    | —                                                                               |
| Rolling one-replica-at-a-time deploys                                                                | `scripts/deploy-prod.sh` `rolling_recreate_service` | —                                                                               |

Decision: [ADR-076](../13-adr/adr-076-chat-stream-durability.md).

## 16. ClawAI Threads — Planned

Research-backed publications and community workflows are specified in the
[Threads product spec](clawai-threads-product-spec.md) and
[ADR-159](../13-adr/adr-159-clawai-threads-two-service-architecture.md).
Implementation is in progress; do not describe Threads as shipped until its
generation, publication, safety, discovery, and QA paths are verified.
The ranked improvement backlog (release blockers first) is in
[Threads improvement backlog](clawai-threads-improvement-backlog.md).

The Threads Board (signed-in browse and search at `/board`, no author names on cards, noindex, language filter defaults to the UI locale) and its public read-only twin for guests at `/threads/board` (same smart search, indexable, every action shows a sign-in prompt) are code in progress and not verified live; see the [Threads product spec](clawai-threads-product-spec.md) and [ADR-178](../13-adr/adr-178-the-board-is-a-portal-surface-seo-stays-on-threads-slug.md).

## 17. Live & Video Intelligence (was Live Intelligence) — Partial (deployed; recorded videos and one-click summary verified locally 2026-11-25)

Renamed 2026-11-24 (owner): nav "Live & Videos", title "Live & Video Intelligence". Live streams AND recorded videos
from 18 verified platforms, played along or summarized in one click ([ADR-221](../13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md)
batch 6). The public page (same URL) carries the owner's two screen recordings and three real phone screenshots, and
names no price; the platforms page lists only platforms that passed the real link sweep. The table below is the
batch-1 record.

Live captions, summary cards and highlights for a live stream, with shared processing
(many viewers, one analysis). Spec: [live-intelligence-spec.md](live-intelligence-spec.md);
decision: [ADR-221](../13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md).

| Claim on the public page                                                                     | Evidence                                                                                                            | Limit the copy must respect                                                              |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Page at `/features/live-intelligence`, 13 locales, FAQPage data                              | `live-intelligence-overview-page.tsx`, `live-intelligence-marketing-content/`, `live-intelligence-seo.constants.ts` | No screenshots or video yet: the page makes no visual claim until real captures exist    |
| AI analysis runs on HLS streams the user may analyze; YouTube plays but is never analyzed    | spec, owner decision 1                                                                                              | Never imply YouTube analysis; the page says so in the sources section and the FAQ        |
| Captions arrive about 7-12 s behind the speech                                               | spec, owner decision 3                                                                                              | Never say real time or instant                                                           |
| Free minutes a month: Free 30, Starter 120, Plus 300, Pro and above 600; then $0.02 a minute | spec decision 4; `live-intelligence-marketing.constants.ts`                                                         | Seeded defaults, admin-editable; Plus and team/scale/unlimited are owner-unconfirmed (¹) |

Verified on the dev stack 2026-11-22: API smoke 28/28, billing journey 9/9, 100 concurrent viewers on one run, 10 YouTube
channels (6 played, 4 YouTube "unavailable" with the fallback link), browser desktop and mobile pause, resume and
captions. Not done: no production deploy, the 3 s caption target is not met by design, no native-speaker translation
review, marketing media pending. Record: [change](../changes/2026-11-22-live-intelligence.md).

The page ships ahead of the feature's release: confirm the plan minutes against the admin page and
retake any media before launch.

## 18. Highlight Studio — Live behind admin settings (2026-11-30); launched for narrated video

A long recorded video becomes short highlight clips. The user pastes a link (YouTube or another platform the Live
& Video Intelligence resolver supports), picks 3 to 5 AI models (Free picks 3), and chooses how many clips (up to
the plan's limit), which kinds of moments, portrait, landscape or both, and the language of the copy. ClawAI's servers scan every
frame and the whole soundtrack; the picked models study only the strongest moments, together with web research about
the topic. Every clip comes with a title, a description and one line of comma-separated tags in the chosen language,
each with a copy button, and is always downloadable. It is in production behind the administrator's settings (policy
and per-role or per-plan feature switches, [ADR-242](../13-adr/adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md)).
**YouTube upload is not available**: it waits for Google keys and has never run against Google, so nothing public may
say it works. The launch label is "works best on narrated video". Decisions:
[ADR-237](../13-adr/adr-237-highlight-studio.md); the 2026-12-13 quality wave (speech, captions, per-clip research, more moments) is
[ADR-303](../13-adr/adr-303-highlight-quality-speech-moments-research.md). Page: `/features/highlight-studio` (rule 66).

| Claim on the public page                                                                                                                  | Evidence                                                                                                                                               | Limit the copy must respect                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page at `/features/highlight-studio`, 13 locales, FAQPage data, real app screenshots                                                      | `highlight-studio-overview-page.tsx`, `highlight-studio-marketing-content/`, `highlight-studio-marketing.constants.ts`                                 | Screenshots and the demo video are English; footage is NASA Science (video: CC BY)                                                                                                       |
| Works best on narrated video                                                                                                              | ADR-237 decision 12; `HighlightNarratedNote`; the page's `launchNote` equals `highlights.wizard.narratedNote` in 13 locales (a test)                   | Keep until the cutter handles unscripted talk                                                                                                                                            |
| 3 to 5 models, none has to look at images (those that can are marked); Free picks 3                                                       | `HIGHLIGHT_PICKS_MIN/MAX`, `HIGHLIGHT_VISION_PICKS_MIN` (0); `highlightMaxPicks`                                                                       | Never name a model; never say the pictures are always checked by the picked models                                                                                                       |
| The longest video depends on the plan and is shown before the start                                                                       | live policy `maxSourceSeconds` (`GET /highlights/plans`); the per-plan section; `highlight-plan-limits.tsx` in the app                                 | No minimum exists in code: the copy writes no length, the live section writes it                                                                                                         |
| Servers scan every frame and the sound; models study the strongest moments                                                                | lead decisions; design `03-vision.md`, `04-audio.md`, `06-selection.md`                                                                                | Never say every frame goes to an AI model                                                                                                                                                |
| Clips up to the plan's limit, fewer if the video lacks strong moments                                                                     | live policy `maxClips` per plan, shown by the per-plan section                                                                                         | The copy writes no number (a test fails on one)                                                                                                                                          |
| What every plan includes: jobs a month and a day, longest video, clips, output quality                                                    | `HighlightStudioPlanLimits` reads `GET /highlights/plans` (ADR-256) on the server, revalidated every 60 s; pricing cards carry one line                | Unreachable or 503: the section is not drawn. Never a figure of ours. Admin-editable policy                                                                                              |
| You can also upload a video file from your computer (the FAQ "Which videos can I use?")                                                   | ADR-254: `/highlights/uploads`, `HighlightUploadPanel`; policy `fileSourceEnabled` (absent = on), `maxUploadBytes` (default 4 GiB)                     | Say nothing about formats or sizes (admin policy); if an administrator switches files off, the sentence is no longer true                                                                |
| Portrait, landscape or both; a different shape keeps the whole picture over a blur                                                        | `HighlightRenderLayout.FIT_BLUR`, `highlight-ffmpeg-filter.utility.ts`                                                                                 | Never say a clip is cropped; there is no smart reframing                                                                                                                                 |
| Title, description and comma-separated tags in 13 languages, copy buttons, download                                                       | `HIGHLIGHT_TITLE_MAX_CHARS`, `HIGHLIGHT_TAGS_MAX_CHARS`; `highlight-copy-field.tsx`; real jobs of 2026-11-30                                           | None                                                                                                                                                                                     |
| YouTube upload is not available                                                                                                           | `HighlightYoutubeAvailability.NOT_CONFIGURED` until an administrator enters Google keys; policy `uploadsEnabled: false`                                | One FAQ answer says "not yet". When upload ships, add it with the rules in ADR-237 point 7                                                                                               |
| ClawAI pays the AI models of a Free video; Free has smaller limits and a shared daily budget                                              | ADR-237 decision 10; `platformFreeDailyBudgetMicroUsd`, `HighlightPlatformBudgetService`; seeded `FREE_PLAN`                                           | A spent budget makes the call fail for now: say "try again another day". No figure                                                                                                       |
| Estimate (or "ClawAI covers it") first, pause at the approved cap, real wallet charge shown                                               | `isHighlightFullyCovered`, `HighlightPauseReason.APPROVED_CAP`, `walletChargeMicroUsd` (ADR-237 decision 11)                                           | No price and no plan figure: they are admin policy                                                                                                                                       |
| Priced by source length, clip versions made and model use                                                                                 | policy `priceMicroUsdPerSourceMinute` and `priceMicroUsdPerRendition`                                                                                  | None                                                                                                                                                                                     |
| A video job uses your daily AI tokens; with none left it will not start or it pauses                                                      | ADR-257; `HighlightPauseReason.TOKENS`, `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED`, `dailyTokensEstimate`                                                      | No token figure: it is the plan's own. The public page is silent on it                                                                                                                   |
| Results downloadable for 4 hours, then deleted; making them again is a new, charged job                                                   | policy `resultRetentionHours: 4` (pinned per job); `highlights/retention`, ADR-249                                                                     | Admin-editable: re-check the page (and its test NUMBER_FACTS) if the policy value changes                                                                                                |
| Speech is heard with the language and topic as context; a wrong-language or unreadable line is left out of the captions, never translated | ADR-303 (S1, S3): file-service `languageHint`/`context`/`models`, `highlightScreenPhrases`; admin speech chains (`runbook-highlight-speech-chains.md`) | Best effort: the hints steer a model, they do not guarantee a language or every word. Say "checked", never "perfect". No model name, no number                                           |
| Captions are corrected from context (names, game terms) and shown in short lines timed on the words                                       | ADR-303 (S3): `HighlightCaptionCorrectionManager`, `splitHighlightPhrase` (cues of about 3 s)                                                          | The correction may fix a word or drop a line, never add one; a failed correction shows the heard words. Do not say captions are always right                                             |
| A clip's title, description and tags can use research done for that clip alone                                                            | ADR-303 (S2): COPY `research:R`, gateway `COPY_CLIP_RESEARCH`                                                                                          | Only with web search and a platform model available, and a clip whose research failed gets the ordinary text. Say "can", never "always"; no source claims beyond what the clip text says |
| More candidate moments are considered, and each is looked at twice by models that see images                                              | ADR-303 (S4a): `candidatesPerClip`/`maxCandidates` policy keys, sweep 2 frames a second, close look, 16 images a judge call                            | Write no number (policy data, a test fails on one). Never say every frame goes to an AI model                                                                                            |
| When fewer clips pass than asked, the next best are listed as "maybe" and rendered only if the user picks them                            | ADR-303 (S4b): `GET jobs/:id/maybes`, `POST jobs/:id/maybes/:candidateId/pick`                                                                         | **Not claimed yet**: the job-view list and the pick exist but no real job has shown them. Add this to the page only after one did                                                        |

Linked from the footer, the features hub, the homepage, the pricing page, the Live & Video Intelligence page and
the app's `/highlights` screen. The page carries a click-to-play demo video of one real job (recorded 2026-12-01,
waiting time cut out, no sound, `marketing-videos.constants.ts`). Open: localized screenshots and video (they are
English) and a native-speaker review of the 12 translations. Retake guide:
[marketing screenshots](../features/highlight-studio/marketing-screenshots.md). Record:
[change](../changes/2026-11-29-highlight-marketing.md), [QA](../qa-evidence/2026-11-29-highlight-marketing.md).

## 19. Deep research — LAUNCHED to everyone 2026-12-18 (page built 2026-12-17)

**Launch note (2026-12-18):** key 1 is on, so the page is in the sitemap, `llms.txt`, feed, footer and Lighthouse; key 2 (`deep_research.public`) is on in production. Free includes 2 jobs a month (drawn live from the catalogue, never typed in copy). The text below was written before launch and describes how the two keys work.

A research mode that works in the background across many public sources and languages and writes a long, cited report
with its sources listed and what could not be opened ([ADR-307](../13-adr/adr-307-deep-research-is-a-research-mode-and-a-paid-job.md)).
The public page `/features/deep-research` and the teasers on the home, features and pricing pages are built and
**invisible**: the route answers 404 and nothing links to it until BOTH launch keys are on. Key 1 is
`DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED` in `deep-research-marketing.constants.ts` (while false the page has no registry entry,
so it is in no sitemap, `llms.txt`, feed, footer or hreflang set). Key 2 is the public setting that makes the plan catalogue
carry the Deep research fields (plan-column slice); with the fields absent the page, teasers and pricing line say nothing.
Launch flips both in one change. Wording rule: "the public web, news in many languages, forums, blogs and public social
posts"; never "all platforms", never a success rate, no provider or competitor names, no number in the copy (the allowance per
plan and the price above it are drawn live from the catalogue). The outline of a report on the page is labelled as an example.

| Claim on the public page                                                                                            | Evidence                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Long report with sources, many sources and languages, runs in the background, chat or own page, kept and exportable | PLAN 6.8 / ADR-307; **not built yet at the time of writing: re-verify each claim against the shipped slices before launch**                  |
| Written by the chat model the user picked                                                                           | CONTRACTS section 5 (chat-service writes with the job's model); **verify at launch**                                                         |
| Sources labelled (state, mainstream, independent), unknown left unlabelled; what could not be opened is listed      | PLAN 0.3 item 11 and 6.8 item 5; **verify at launch**                                                                                        |
| Plan allowance and price above it                                                                                   | live plan catalogue (`deepResearchJobsPerMonth`, `deepResearchOveragePriceMicroUsd`); `DeepResearchPlanLimits`, `buildDeepResearchPlanFacts` |
| No screenshots, no video                                                                                            | nothing exists to capture yet; add real captures at launch (rule 66 item 5)                                                                  |

**"How we read the web"** (`/how-we-read-the-web`, public now): the reader is `ClawAI-ResearchBot` (`RESEARCH_BOT_USER_AGENT`,
`ROBOTS_USER_AGENT_TOKEN`), robots.txt is read before a page is opened (`FetchService`), one link a user hands it is read
whatever robots.txt says, removal requests go to the company's public address (`PUBLIC_CONTACT_EMAIL`). The page does NOT say the
reader always uses its own name: some fetch routes use a browser-like identity after a block (`TLS-impersonate`, headless). Review
that wording if those routes change. Evidence: `research-service/src/modules/fetch/services/fetch.service.ts`.

---

## 20. Platform connections in every chat — Built 2026-12-23, never run end to end (page: `/features/platform-connections`)

A normal message in any chat mode can ask the user to connect a platform (GitHub, Google Drive, Jira, Slack and the like) and then
read from or change it, with a card for the connection and a card for each permission
([ADR-324](../13-adr/adr-324-a-normal-message-can-ask-to-connect-a-platform-and-then-use-it.md),
[feature page](platform-connections.md)). **Status: Partial at best until the QA record has passing lanes.** The public page is **held back** behind
`PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED` (default false, review K H7) and answers 404 until the claims below are proven. Wording rule: say what the
product asks and does; name a platform only after it passed the local proof stack and one real sign-in; no count of platforms, no
logo wall, no plan numbers (they live in the plan catalogue).

| Claim on the public page                                               | Evidence                                                                                                                    | Limits the copy must respect                                          |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Asks to connect a platform it needs, then goes on with the same answer | `apps/claw-chat-service` platform-need and connect pause (K3); `apps/claw-plugin-service/src/modules/connect-requests` (K3) | Verify against the QA record; the @ path is the one proven today      |
| Asks before reading your account and before every change               | `plugin-invoke.service.ts`, `consent-gate.manager.ts`, `consent-invoke.integration.spec.ts`                                 | A delete asks every time; no claim about what a vendor's own app does |
| Per-tool Ask, Always or Never and disconnect                           | `/plugins/connections` page (K4), `GET/PATCH/DELETE /plugins/connections` (K2)                                              | Page spec written, not run                                            |
| Sign-in happens on the platform's own page                             | `apps/claw-plugin-service/src/modules/oauth`, `oauth-connect.integration.spec.ts`                                           | OAuth platforms only                                                  |
| Same cards in chat, Compare and the labs                               | `plugin-surfaces.parity.spec.ts`, `context/chat-surface-parity-map.md`                                                      | Only the surfaces the parity map marks proven                         |

## 21. Video, voice, music and vendor tools in chat — Live 2026-12-24; public page `/features/video-in-chat`

Multi-scene video from a chat request (storyboard, scenes, voice, music, assemble, check), a voice chain with fallbacks, music with
a backup, a speech-to-text chain, and web search and code runs by the chat model's own vendor. Spec:
[video-voice-and-vendor-tools-spec.md](video-voice-and-vendor-tools-spec.md). Decision: [ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md).
**Status: Shipped for videos of several scenes; other parts as below.** Proven live on production on 2026-12-24 and switched on for
users: a filmed Arabic video of two scenes with voice and captions (10 s, 720p, $0.36), a 480p filmed one, a 15 s drawn one and the
Free plan's one drawn video of 15 s. A Pro account without credit was refused in words. Limits (admin settings): up to 60 seconds,
15 by default; at most $8 a video; Start is asked above $1; Free gets one 15-second drawn video a month with a small end card.
Read aloud (Grok, Google), pictures and single clips were tried with real vendors; the ElevenLabs voice was not. Vendor web search and
code tools are on for paid plans and proven live only with an OpenAI model.

Public page (rule 66): `/features/video-in-chat`, 13 locales, two videos the product made (with their spoken words written out),
two real screenshots of the video card, FAQPage and VideoObject data, linked from the footer, the features hub and pricing, in the
sitemap and `llms.txt`. One switch takes it all down: `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED`. Screenshot retake notes:
`apps/claw-frontend/public/marketing/app/README.md`. It names no price and no partner video or voice vendor.

| Capability                                                             | Evidence                                                                                                                                             | Limits                                                                                                      |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A video project: storyboard, scenes, one finished file                 | `apps/claw-image-service/src/modules/video-project/`; storyboard writer `apps/claw-chat-service/src/modules/video-director/`; file-service `compose` | On. Captions come with a voice; quality check off by default; pictures of a drawn video built, not run live |
| Each paid step holds its own money, margin 20% on video/music/pictures | `PaygMeter`, `weighted_usage_records`, `auth.mediaMarginBps`                                                                                         | Unit-tested only; ADR-329 now records the per-step holds                                                    |
| Voice chain with four admin slots, music with a backup                 | `apps/claw-image-service/src/modules/audio-generation/`                                                                                              | Read aloud moves to this chain (routing data migration empties the old role); no real vendor tried          |
| Speech to text chain (Gemini, Groq, OpenAI)                            | `apps/claw-file-service` `file.stt.*` settings                                                                                                       | Only providers with a connector and a price row run                                                         |
| Vendor web search and code runs during an answer                       | `apps/claw-chat-service/src/modules/vendor-tools/` (`decideVendorTool`)                                                                              | CHAT and COMPARE only; off for Free by default; not in deep research, privacy modes or the coding agent     |

---

## Known documentation drift found by this audit

- [ADR-087](../13-adr/adr-087-cross-thread-retrieval.md) says cross-thread context
  is off by default; it has been on by default since migration
  `20260917000000_cross_thread_context_on_by_default`.
- ~~The Team plan's seeded description ("Shared workspaces and a large pooled
  allowance") promised pooling that does not exist~~ — fixed 2026-09-29
  (migration `20260929100000_team_plan_description_drops_pooling_claim`, seed text
  now "A large monthly allowance for heavy daily use."); the feature itself is
  still REQ-POS-005.
