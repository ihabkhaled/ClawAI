/**
 * Which product surface spent a user's PAYG credit.
 *
 * Recorded on every ledger row because "where did my $5 go" is otherwise
 * unanswerable, and an unanswerable spend question becomes a support ticket and
 * then a chargeback. The billing page renders this directly.
 *
 * One member per place that can reach a paid provider. Adding a new surface
 * without adding a member here is what lets spend become anonymous again, so
 * `rules/37-payg-credit-integrity.md` requires the two to change together.
 */
export enum PaygSurface {
  /** Ordinary chat, including regenerate and edit-resend. */
  CHAT = 'CHAT',
  /** Compare mode — one row per lane, not one per run. */
  COMPARE = 'COMPARE',
  /** The judge / critic second pass over a compare run. */
  JUDGE = 'JUDGE',
  /** The nine advanced orchestration labs. `workflow` narrows which one. */
  ORCHESTRATION = 'ORCHESTRATION',
  /** Image generation, including each attempt of an auto-fallback chain. */
  IMAGE = 'IMAGE',
  /** Document/file content generation. */
  FILE_GENERATION = 'FILE_GENERATION',
  /** The runtime-v2 agent loop behind the coding agent. One row per turn. */
  CODING_AGENT = 'CODING_AGENT',
  /** Workspace AI actions, multi-model review, chain drafting, handoff. */
  WORKSPACE_ACTION = 'WORKSPACE_ACTION',
  /** Router-initiated inference triggered by a message event. */
  ROUTING = 'ROUTING',
  /**
   * Speech-to-text of an uploaded audio file or voice note (file-service).
   * One row per PROVIDER ATTEMPT: a fall-through to a second provider is a
   * second paid call. Priced per second of input audio on a per-unit row
   * (`audioPerUnitMicroUsd`, OpenAI whisper-1) or per token (Gemini).
   */
  TRANSCRIPTION = 'TRANSCRIPTION',
  /**
   * Stateless, billed read of an audio file or a video's audio track as text
   * (file-service `POST /files/transcribe-text`, used by the coding agent to
   * "read" media from a workspace). Same provider walk and the same units as
   * TRANSCRIPTION, but nothing is stored, so it is a separate surface: "where
   * did my $5 go" must tell an attachment's transcript from a tool read.
   * One row per PROVIDER ATTEMPT. Never free-allowance eligible (per-unit).
   */
  TRANSCRIPTION_READ = 'TRANSCRIPTION_READ',
  /**
   * Text-to-video and image-to-video generation (image-service video module,
   * ADR-137). One row per PROVIDER ATTEMPT, priced per SECOND of video produced
   * (`videoPerUnitMicroUsd`): a clip is billed for the seconds the provider made,
   * never for tokens.
   */
  VIDEO = 'VIDEO',
  /**
   * The helper vision model that describes an attached image for a chat lane
   * whose model cannot see (chat-service, ADR-120 batch 5). One row per
   * (turn, image, candidate attempt): compare lanes and the judge in the same
   * turn reuse one description, so one image is one paid call.
   */
  VISION_HELPER = 'VISION_HELPER',
  /**
   * Text-to-speech of an assistant reply ("Read aloud", chat-service,
   * multimodal batch 9). One row per PROVIDER ATTEMPT. Priced per character
   * synthesised on a per-unit row (`ttsPerCharacterMicroUsd`, OpenAI tts-1)
   * or per token (Gemini TTS). Never mixed with TRANSCRIPTION: speech out and
   * speech in are different products with different prices.
   */
  TTS = 'TTS',
  /** Model calls made for a user-capped Threads generation job. */
  THREADS = 'THREADS',
  /**
   * Live Intelligence (ADR-221): eligible active AI viewing of a shared live
   * stream analysis, settled by live-service in 60-second blocks (requestId
   * `live:<sessionId>:<blockIndex>`) after the plan's free monthly seconds.
   * The shared provider cost (platform-paid STT and summaries) is recorded once
   * by live-service and never charged per viewer beyond the per-minute price.
   * Never free-allowance eligible (per-unit, like TRANSCRIPTION_READ).
   */
  LIVE_INTELLIGENCE = 'LIVE_INTELLIGENCE',
  /**
   * The user-billed model call behind Live "Enhance" (live-service), priced per
   * token like chat. Separate from LIVE_INTELLIGENCE, which is a fixed-price
   * surface: a token-priced call under it is refused for everyone, which is why
   * Enhance never worked until 2026-11-29. Not free-allowance eligible.
   */
  LIVE_ENHANCE = 'LIVE_ENHANCE',
  /**
   * Highlight Studio platform work (live-service highlights): source minutes
   * analysed and clip renditions produced. A fixed admin price in integer
   * micro-USD (no tokens), one short hold per unit of work. Never free-allowance
   * eligible. A separate surface from HIGHLIGHT_MODELS because one surface
   * cannot be both fixed-price and token-priced.
   */
  HIGHLIGHT_STUDIO = 'HIGHLIGHT_STUDIO',
  /**
   * The models a user picked for a Highlight Studio job (judging and copy),
   * priced per token like chat, on top of HIGHLIGHT_STUDIO and inside the job's
   * approved maximum. Never free-allowance eligible.
   */
  HIGHLIGHT_MODELS = 'HIGHLIGHT_MODELS',
  /**
   * One Deep research job above the plan's monthly count (ADR-307). A fixed admin price in integer
   * micro-USD, held when the job starts, settled when it delivers and released when it does not.
   * The report's own model call is ordinary CHAT spend, never part of this. Never free-allowance
   * eligible.
   */
  DEEP_RESEARCH = 'DEEP_RESEARCH',
}

// Deliberately NOT a member: RESEARCH. Ordinary research enrichment reaches search SaaS
// (Brave, Exa, Tavily, ...), never a paid model, and is metered separately
// through FeatureUsageRecord's WEB_SEARCH / WEB_FETCH / WEB_EXTRACT allowances.
// A member with no producer is worse than an absent one - it makes the enum
// claim a spend path the system does not actually attribute, and it defeats the
// exhaustiveness test that stops a NEW paid surface from shipping anonymously.
