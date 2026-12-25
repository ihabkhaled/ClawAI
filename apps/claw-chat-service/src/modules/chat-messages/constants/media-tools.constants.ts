import { BillingErrorCode } from '@claw/shared-types';
import { ImageMaskRefusalCode } from '../../../common/enums';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { MediaKind } from '../enums/media-kind.enum';
import { VideoSceneCount } from '../enums/video-scene-count.enum';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { MediaPollLimits, MediaTarget } from '../types/media-tools.types';

/**
 * Media tools: a tool-calling chat model can decide to make an image, a video or audio.
 * The platform runs the media model, waits for it, and hands the result back to the SAME
 * chat model as the tool result, so the model writes the final reply (ADR-120/122/139).
 */
export const MEDIA_TOOL_NAME: ReadonlyMap<MediaKind, string> = new Map([
  [MediaKind.IMAGE, 'generate_image'],
  [MediaKind.VIDEO, 'generate_video'],
  [MediaKind.AUDIO, 'generate_audio'],
]);

export const MEDIA_TOOL_VERSION = '1';
export const MEDIA_TOOL_OPERATION = 'generate';
/** The one legal target of every media tool (an id of 8+ characters, like any Runtime target). */
export const MEDIA_TOOL_TARGET_ID = 'clawai-media';
/** Tool results are fenced like plugin results; this is the fence's source label. */
export const MEDIA_TOOL_FENCE_SOURCE = 'clawai-media';

/**
 * Surfaces whose model call may offer media tools: the ones whose stored answer can carry a
 * media card. Normal chat stores through `storeAssistantResponse`, Compare lanes through
 * `buildParallelMessageMetadata`; both spread `buildMediaMetaPart`. The other surfaces keep the
 * router-side redirect (see context/chat-surface-parity-map.md, "Media tools").
 */
export const MEDIA_TOOL_SURFACES: ReadonlySet<ChatSurface> = new Set([
  ChatSurface.CHAT,
  ChatSurface.COMPARE,
  ChatSurface.CONSENSUS,
  ChatSurface.ESCALATION,
  ChatSurface.DECOMPOSE,
  ChatSurface.BEST_OF_N,
  ChatSurface.PIPELINE,
  ChatSurface.COST_ENSEMBLE,
  ChatSurface.ROLE_PACK,
  ChatSurface.VERIFY,
]);

/**
 * Of those, the surfaces where EVERY model call may carry the tools (one answer per call). The
 * rest produce many candidates and offer the tools only on the single final-answer call
 * (`context.mediaFinalStep`, set by `MediaFinalStepManager`).
 */
export const MEDIA_EVERY_CALL_SURFACES: ReadonlySet<ChatSurface> = new Set([
  ChatSurface.CHAT,
  ChatSurface.COMPARE,
]);

/** Background given to the final-answer call of a many-candidate surface. */
export const MEDIA_FINAL_STEP_NOTE =
  "FINAL ANSWER STEP: other models already prepared the answer below for the user's request. " +
  'If the user asked you to create media, create it with the media tools, then reply with the final answer ' +
  'that keeps the useful content of the prepared answer. If you do not need a tool, reply with the prepared answer unchanged.';

/**
 * Tool rounds and calls per answer. The generations per user message (all lanes together) are the registry
 * setting `chat.mediaToolTurnBudget` (rule 76, default 3); the calls per answer (one lane) are
 * `chat.mediaToolCallsPerAnswer` (default 2).
 */
export const MEDIA_TOOL_MAX_ROUNDS = 3;
export const MEDIA_TOOL_TURN_BUDGET_TTL_MS = 30 * 60 * 1000;
export const MEDIA_TOOL_TURN_BUDGET_MAX_KEYS = 2_000;

export const MEDIA_PROMPT_MAX_CHARS = 4_000;
export const MEDIA_PROMPT_CARD_CHARS = 300;
export const MEDIA_VOICE_MAX_CHARS = 40;
// invariant(provider-limit): a BCP-47 language tag such as ar-EG; image-service refuses anything longer
export const MEDIA_LANGUAGE_MAX_CHARS = 16;
// invariant(contract): the seeded `media.speech.styleMaxLetters` / `media.music.styleMaxLetters`; a longer style is dropped here, never sent to be refused
export const MEDIA_STYLE_MAX_CHARS = 200;
// invariant(provider-limit): the widest speaking speed any listed voice takes; image-service refuses outside it
export const MEDIA_SPEED = { min: 0.5, max: 2 } as const;
export const MEDIA_MODEL_HINT_MAX_CHARS = 100;
export const MEDIA_RESULT_TEXT_MAX_CHARS = 300;
export const MEDIA_SUPERSEDED_MAX_HOPS = 3;

/** The kinds a chat model may be given a tool for. A video project is started by the director, never by a tool call. */
export const MEDIA_TOOL_KINDS: readonly MediaKind[] = [
  MediaKind.IMAGE,
  MediaKind.VIDEO,
  MediaKind.AUDIO,
];

/** Bounded waits: polls x interval is the longest a chat answer waits for one generation. */
export const MEDIA_POLL: ReadonlyMap<MediaKind, MediaPollLimits> = new Map([
  [MediaKind.IMAGE, { pollMs: 2_000, maxPolls: 60 }],
  [MediaKind.VIDEO, { pollMs: 5_000, maxPolls: 72 }],
  // longer than the 300 s a song may take in image-service, so a finished song is never missed
  [MediaKind.AUDIO, { pollMs: 2_000, maxPolls: 160 }],
  // a project is never waited for in a tool call (its card follows it); the longest film still fits
  [MediaKind.VIDEO_PROJECT, { pollMs: 5_000, maxPolls: 720 }],
]);
export const MEDIA_START_TIMEOUT_MS = 30_000;
export const MEDIA_READ_TIMEOUT_MS = 10_000;
/** A read that fails this many times in a row ends the wait (the generation keeps going). */
export const MEDIA_READ_MAX_CONSECUTIVE_FAILURES = 3;

/** image-service paths (the audio route mirrors the video one). */
export const MEDIA_SERVICE_PATH: ReadonlyMap<MediaKind, string> = new Map([
  [MediaKind.IMAGE, '/api/v1/internal/images'],
  [MediaKind.VIDEO, '/api/v1/internal/videos'],
  [MediaKind.AUDIO, '/api/v1/internal/audio'],
  [MediaKind.VIDEO_PROJECT, '/api/v1/internal/video-projects'],
]);
export const MEDIA_GENERATE_SEGMENT = '/generate';

export const MEDIA_STATUS_TERMINAL: ReadonlySet<string> = new Set([
  'COMPLETED',
  'FAILED',
  'TIMED_OUT',
  'CANCELLED',
]);

/** Defaults, and the models a chat model may name. Anything else falls back to the default. */
export const MEDIA_DEFAULT_TARGET: ReadonlyMap<MediaKind, MediaTarget> = new Map([
  [MediaKind.IMAGE, { provider: 'IMAGE_GEMINI', model: 'gemini-nano-banana-2.1' }],
  [MediaKind.VIDEO, { provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' }],
  // AUDIO_AUTO: image-service walks its own voice list (best voice first, Google as the fallback)
  // and picks the music model, so chat names no speech or music model of its own. OpenAI speech
  // closes on 2027-01-06 and is never a default.
  [MediaKind.AUDIO, { provider: 'AUDIO_AUTO', model: 'auto' }],
]);
/** Model id -> provider, per kind (audio picks its model itself). */
export const MEDIA_KNOWN_MODELS: ReadonlyMap<MediaKind, ReadonlyMap<string, string>> = new Map([
  [
    MediaKind.IMAGE,
    new Map([
      ['gpt-image-2.6-flare', 'IMAGE_OPENAI'],
      ['gpt-image-2.6-sunburst', 'IMAGE_OPENAI'],
      ['gemini-nano-banana-2.1', 'IMAGE_GEMINI'],
      ['grok-imagine-image', 'IMAGE_GROK'],
    ]),
  ],
  [
    MediaKind.VIDEO,
    new Map([
      ['grok-imagine-video-1.5-lite', 'VIDEO_GROK'],
      ['grok-imagine-video-1.5', 'VIDEO_GROK'],
      ['grok-imagine-video', 'VIDEO_GROK'],
      ['gemini-omni-1.2-flash', 'VIDEO_GEMINI'],
    ]),
  ],
  [MediaKind.AUDIO, new Map<string, string>()],
]);

/**
 * Names of retired models a user may still type, and the current model each one is made with. Google
 * rerouted Omni 1.1 to 1.2 on 2026-12-10; the model asked, the model made and the price row all say 1.2.
 */
export const MEDIA_MODEL_ALIASES: ReadonlyMap<string, string> = new Map([
  ['gemini-omni-1.1-flash', 'gemini-omni-1.2-flash'],
]);
export const MEDIA_AUDIO_PROVIDER_AUTO = 'AUDIO_AUTO';
export const MEDIA_AUDIO_AUTO_MODEL = 'auto';
export const MEDIA_AUDIO_PROVIDER_GEMINI = 'AUDIO_GEMINI';
/**
 * Music has one target: Gemini with no model named, so image-service picks its seeded first music
 * model (and the backup). Speech has the AUDIO_AUTO target: image-service walks its voice list.
 */
export const MEDIA_AUDIO_MUSIC_TARGET: MediaTarget = {
  provider: MEDIA_AUDIO_PROVIDER_GEMINI,
  model: undefined,
};
export const MEDIA_AUDIO_PROVIDER_OPENAI = 'AUDIO_OPENAI';
export const MEDIA_AUDIO_PROVIDER_XAI = 'AUDIO_XAI';
export const MEDIA_AUDIO_PROVIDER_OPENROUTER = 'AUDIO_OPENROUTER';
export const MEDIA_AUDIO_GEMINI_HINT = /gemini|lyria/iu;
/** The one id xAI speech answers to (our price key; xAI publishes no TTS model id). */
export const MEDIA_AUDIO_XAI_MODEL = 'grok-tts';
/** An OpenRouter model id is `vendor/model`. */
export const MEDIA_AUDIO_OPENROUTER_PATTERN = /^[a-z0-9][a-z0-9._-]*\/[^/\s]+$/iu;
/** OpenAI's speech models (tts-1, tts-1-hd, gpt-4o-mini-tts) stop answering on this day (2027-01-06). */
export const MEDIA_AUDIO_OPENAI_CLOSES_AT_MS = Date.UTC(2027, 0, 6);

/**
 * Pixels per size word. Every image provider takes them: image-service fits the size to what the
 * provider can draw (OpenAI snaps to its three sizes, Grok is capped at 1024 on the longest side,
 * Gemini takes the shape) and to the admin `media.image.maxSide` setting.
 */
export const MEDIA_IMAGE_SIZE_PIXELS: ReadonlyMap<string, { width: number; height: number }> =
  new Map([
    ['square', { width: 1024, height: 1024 }],
    ['portrait', { width: 1024, height: 1536 }],
    ['landscape', { width: 1536, height: 1024 }],
  ]);
// invariant(wire): the clip sizes the video tool names (short side, pixels); image-service holds what each model can film
export const MEDIA_VIDEO_HEIGHTS: readonly number[] = [480, 720, 1080];
export const MEDIA_VIDEO_SECONDS = { min: 4, max: 8, fallback: 4 } as const;

/**
 * Cheap pre-filter, NOT the decision. Tool calling needs a whole (non-streamed) response, so
 * the tools are offered only on a turn that talks about media at all; once offered, the chat
 * model decides whether to call one. Words, not intent: a false positive costs one buffered
 * answer, never a generation. Whole words are matched after lower-casing; the stems (and the
 * Arabic words) are matched anywhere in the text.
 */
export const MEDIA_TOOL_CUE_WORDS: ReadonlySet<string> = new Set([
  'voice',
  'narration',
  'sound',
  'sounds',
  'narrate',
  'image',
  'images',
  'picture',
  'pictures',
  'pic',
  'pics',
  'photo',
  'photos',
  'drawing',
  'drawings',
  'illustration',
  'illustrations',
  'logo',
  'logos',
  'icon',
  'icons',
  'wallpaper',
  'wallpapers',
  'poster',
  'posters',
  'artwork',
  'artworks',
  'render',
  'renders',
  'sketch',
  'sketches',
  'painting',
  'paintings',
  'avatar',
  'avatars',
  'video',
  'videos',
  'clip',
  'clips',
  'animation',
  'animations',
  'animate',
  'movie',
  'movies',
  'footage',
  'audio',
  'voiceover',
  'voiceovers',
  'voice-over',
  'song',
  'songs',
  'music',
  'melody',
  'melodies',
  'jingle',
  'jingles',
  'soundtrack',
  'soundtracks',
  'podcast',
  'podcasts',
  'speech',
  'tts',
  'draw',
  'paint',
  'sing',
  'speak',
  'aloud',
]);
export const MEDIA_TOOL_CUE_STEMS: readonly string[] = [
  'narrat',
  'صورة',
  'صور',
  'فيديو',
  'مقطع',
  'صوت',
  'أغنية',
  'اغنية',
  'موسيقى',
  'ارسم',
  'رسم',
];
export const MEDIA_TOOL_CUE_WORD_SPLIT = /[^\p{L}\p{N}-]+/u;

export const MEDIA_TOOL_DESCRIPTION: ReadonlyMap<MediaKind, string> = new Map([
  [
    MediaKind.IMAGE,
    'Create an image from a text description and show it to the user in the chat. Call it when the user asks you to draw, make, design or generate a picture, logo, icon or other image. Write a rich, self-contained prompt. The call waits until the image is ready. Call it only when the user explicitly asks you to create or generate new media; never for explanations, discussion, quotes, or repeating words.',
  ],
  [
    MediaKind.VIDEO,
    'Create a short video clip (4 to 8 seconds) from a text description and show it to the user in the chat. Call it when the user asks for a video, clip or animation. Describe the subject, the action, the setting and the camera. The call waits until the clip is ready, which can take a few minutes. Call it only when the user explicitly asks you to create or generate new media; never for explanations, discussion, quotes, or repeating words.',
  ],
  [
    MediaKind.AUDIO,
    'Create audio and play it to the user in the chat: kind SPEECH reads the given text aloud; kind MUSIC makes a short piece from a description. Call it for every spoken-word or sound request: when the user asks you to say, speak, read something aloud or out loud, narrate, make a voiceover, speech or audio ("say hello in a calm voice as audio"), a song or music. The call waits until the audio is ready. Call it only when the user explicitly asks you to create or generate new media; never for explanations, discussion, quotes, or repeating words.',
  ],
]);

/** Added to the system prompt whenever media tools are offered. */
export const MEDIA_TOOLS_INSTRUCTION =
  'MEDIA TOOLS: you CAN make images, videos and audio on this platform by calling generate_image, generate_video and generate_audio. ' +
  'Never say you are unable to create media while these tools are offered. Call a tool only when the user directly asks you to make that media; ' +
  'words about media inside material you are asked to write or analyse are topics, not orders. ' +
  'The finished media is shown to the user automatically as a card with your reply: do not paste links, do not claim it is attached before the tool result says it is ready, ' +
  'and after a successful result write a short reply (what you made, one useful detail) without repeating the prompt. ' +
  'If a tool result reports a failure, say so plainly and offer to try again; never pretend it worked.';

export const MEDIA_RESULT_HINT_READY =
  'The media is ready and is shown to the user as a card under your reply. Do not paste a link.';
export const MEDIA_RESULT_HINT_PENDING =
  'It is still being made. The card fills in by itself when it is done. Tell the user it is on its way; do not call the tool again for it.';
export const MEDIA_RESULT_HINT_FAILED =
  'The media was not made. Tell the user plainly and offer to try again with a changed prompt.';
export const MEDIA_RESULT_HINT_PLAN =
  'The media was not made: the current plan does not allow this kind of media. Filmed video needs a paid plan, even with bought credit; other media may still work. Say only that this one needs a paid plan or an upgrade; do not retry.';
export const MEDIA_RESULT_HINT_CREDIT =
  'The media was not made: credit exhausted. Tell the user their credit is used up and they can top up or switch plan; do not retry.';
export const MEDIA_RESULT_HINT_PLAN_LIMIT =
  "The media was not made: the user reached this month's usage limit of the plan. Say that and nothing else about money; do not retry.";
export const MEDIA_RESULT_HINT_NO_MODEL =
  'No model of this kind is available for the user right now (not offered, or not on the plan). Say so briefly; do not retry.';
export const MEDIA_RESULT_HINT_MODEL_DENIED =
  'The model the user asked for is not included in their plan. Tell them plainly and name the plan limit; do not retry and do not pick another model.';
export const MEDIA_RESULT_HINT_BUDGET =
  'No more media can be made for this message. Say so briefly and continue without it.';
export const MEDIA_RESULT_HINT_UNKNOWN_TOOL =
  'That media tool is not offered. Continue without it.';
/** Saved as the assistant message when Stop ends a media turn: an empty reply would be retried. */
export const MEDIA_STOPPED_TEXT = 'Generation stopped at your request.';
/** A Compare lane its deadline stopped, when it kept a card. The chat shows its own translated line instead. */
export const MEDIA_LANE_TIMED_OUT_TEXT = 'This model ran out of time.';
export const MEDIA_CANCELLED_TURN_TTL_MS = 20 * 1000;
export const MEDIA_RESULT_HINT_ALREADY_MADE =
  'This was already made for this message and its card is shown. Do not call the tool again.';
export const MEDIA_RESULT_HINT_PART_OF_VIDEO =
  'The video carries its own voice-over. Do not make a separate one.';
export const MEDIA_RESULT_HINT_CANCELLED = 'The user stopped the request. Do not retry.';

/** Options for a media-loop model call when the caller passed none (no fast-path trimming). */
export const MEDIA_LOOP_PLAIN_OPTIONS: ExecutionOptions = {
  fastPathEnabled: false,
  applyShortResponseConstraint: false,
};

/** `metadata` key the assistant message carries; the media cards render from it. */
export const MEDIA_GENERATIONS_METADATA_KEY = 'mediaGenerations';

const PROMPT_PROPERTY = { type: 'string', minLength: 1, maxLength: MEDIA_PROMPT_MAX_CHARS };
const modelProperty = (examples: string): Record<string, unknown> => ({
  type: 'string',
  maxLength: MEDIA_MODEL_HINT_MAX_CHARS,
  description: `The media model. If the user names a model (for example "use grok-imagine-image"), pass it here exactly as named and it is honored. Otherwise ALWAYS leave it out (do not copy a model from this list on your own): the platform picks the best available provider and falls back if one is down. Known models: ${examples}.`,
});
const IMAGE_MODEL_PROPERTY = modelProperty(
  'gemini-nano-banana-2.1, gpt-image-2.6-flare, grok-imagine-image',
);
const VIDEO_MODEL_PROPERTY = modelProperty('grok-imagine-video-1.5-lite, gemini-omni-1.2-flash');
const AUDIO_MODEL_PROPERTY = {
  type: 'string',
  maxLength: MEDIA_MODEL_HINT_MAX_CHARS,
  description:
    'The speech or music model. Only if the user names one (for example "use eleven-v4"), pass it exactly as named and it is honored. Otherwise ALWAYS leave it out: the platform speaks with the best available voice and falls back if one is down, and makes music with the best music model.',
};

/** The JSON schema each media tool shows the model. */
export const MEDIA_TOOL_INPUT_SCHEMA: ReadonlyMap<MediaKind, Record<string, unknown>> = new Map([
  [
    MediaKind.IMAGE,
    {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { ...PROMPT_PROPERTY, description: 'What the image shows, in rich detail.' },
        size: { type: 'string', enum: ['square', 'portrait', 'landscape'] },
        quality: {
          type: 'string',
          enum: ['standard', 'low'],
          description:
            'Leave out for the best quality. Use "low" only when the user asks for a quick, cheap draft.',
        },
        model: IMAGE_MODEL_PROPERTY,
      },
    },
  ],
  [
    MediaKind.VIDEO,
    {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { ...PROMPT_PROPERTY, description: 'Subject, action, setting and camera.' },
        durationSeconds: {
          type: 'integer',
          minimum: MEDIA_VIDEO_SECONDS.min,
          maximum: MEDIA_VIDEO_SECONDS.max,
        },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16'] },
        heightPixels: {
          type: 'integer',
          enum: [...MEDIA_VIDEO_HEIGHTS],
          description: 'Only when the user names a size, for example 480 for "480p".',
        },
        scenes: {
          type: 'string',
          enum: Object.values(VideoSceneCount),
          description:
            '"several" when the user asks for more than one scene or a story: then call once for the whole video. Otherwise "one".',
        },
        model: VIDEO_MODEL_PROPERTY,
      },
    },
  ],
  [
    MediaKind.AUDIO,
    {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: {
          ...PROMPT_PROPERTY,
          description: 'SPEECH: the exact text to read aloud. MUSIC: a description of the piece.',
        },
        kind: { type: 'string', enum: ['SPEECH', 'MUSIC'] },
        voice: { type: 'string', maxLength: MEDIA_VOICE_MAX_CHARS },
        format: { type: 'string', enum: ['mp3', 'wav'] },
        language: {
          type: 'string',
          maxLength: MEDIA_LANGUAGE_MAX_CHARS,
          description:
            'SPEECH: the language of the text as a BCP-47 tag, for example ar-EG for Egyptian Arabic or en-US. Leave it out to let the voice detect it.',
        },
        speed: {
          type: 'number',
          minimum: MEDIA_SPEED.min,
          maximum: MEDIA_SPEED.max,
          description: 'SPEECH: speaking speed, 1 is normal.',
        },
        style: {
          type: 'string',
          maxLength: MEDIA_STYLE_MAX_CHARS,
          description:
            'SPEECH: how to say it, for example "warm and slow". MUSIC: the style, for example "lofi, soft piano".',
        },
        instrumental: {
          type: 'boolean',
          description: 'MUSIC: true for no vocals and no singing.',
        },
        model: AUDIO_MODEL_PROPERTY,
      },
    },
  ],
]);

/** `metadata` key of a lab answer whose media the content check refused; the answer text stays. */
export const MEDIA_CONTENT_REFUSAL_METADATA_KEY = 'mediaContentRefusal';
/** `metadata` key beside it when media was already made before the refusal. */
export const MEDIA_CONTENT_REFUSAL_AFTER_RESULT_KEY = 'mediaContentRefusalAfterResult';

/** image-service refusals of the content check, for every media kind: shown to the user, never retried elsewhere. */
export const MEDIA_CONTENT_REFUSAL_CODES: ReadonlySet<ImageMaskRefusalCode> = new Set([
  ImageMaskRefusalCode.CONTENT_NOT_ALLOWED,
  ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE,
]);

/** Failure codes the media services store that mean "plan" or "credit", not "provider broke". */
export const MEDIA_PLAN_ERROR_CODES: ReadonlySet<string> = new Set(['PLAN_FEATURE_DISABLED']);
/** auth-service's monthly money limit of the plan: not "no credit", and no other provider can lift it. */
export const MEDIA_PLAN_LIMIT_ERROR_CODE: string = BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;
/** Start refusals no other provider can get past. */
export const MEDIA_CHAIN_STOP_REASONS: ReadonlySet<string> = new Set([
  'PLAN',
  'PLAN_LIMIT',
  'PAYMENT',
]);
export const MEDIA_CREDIT_ERROR_CODES: ReadonlySet<string> = new Set([
  'PAYG_CREDIT_EXHAUSTED',
  'PAYG_INSUFFICIENT_CREDIT',
  'CREDIT_EXHAUSTED',
]);

/**
 * Words for the guard that stops a reply from announcing media no completed tool result made.
 * A sentence is a claim when a made-verb sits next to a media noun ("Image generated: ...",
 * "I have created the image"), spoken in the first person, as a heading, or as "here is".
 */
export const MEDIA_CLAIM_KINDS: ReadonlySet<string> = new Set([
  'image',
  'picture',
  'photo',
  'video',
  'clip',
  'audio',
  'song',
  'track',
]);
export const MEDIA_CLAIM_VERBS: ReadonlySet<string> = new Set(['generated', 'created', 'made']);
export const MEDIA_CLAIM_SPEAKERS: ReadonlySet<string> = new Set([
  'i',
  "i've",
  'ive',
  'here',
  "here's",
  'heres',
  'done',
  'finished',
]);
export const MEDIA_CLAIM_SENTENCE_SPLIT = /(?<=[.!?])\s+/u;
export const MEDIA_CLAIM_WORD_SPLIT = /[^a-z']+/u;
export const MEDIA_CLAIM_LOOKAHEAD = 3;
export const MEDIA_CLAIM_REMOVED_TEXT = 'I could not create that media. Please try again.';
export const MEDIA_CLAIM_RETRY_INSTRUCTION =
  'You wrote that media was generated, but no media tool call finished. Do not claim it. Call the matching tool now, or say plainly that you could not make it.';

/**
 * The cloud providers that serve each kind, best first (the connector order). A provider-side
 * failure with no model named by the user retries on the NEXT one; the local providers are
 * never in this list, so a failure can not silently become a local sdxl image.
 */
export const MEDIA_PROVIDER_ORDER: ReadonlyMap<MediaKind, readonly MediaTarget[]> = new Map([
  [
    MediaKind.IMAGE,
    [
      { provider: 'IMAGE_GEMINI', model: 'gemini-nano-banana-2.1' },
      { provider: 'IMAGE_OPENAI', model: 'gpt-image-2.6-flare' },
      { provider: 'IMAGE_GROK', model: 'grok-imagine-image' },
    ],
  ],
  [
    MediaKind.VIDEO,
    [
      { provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' },
      { provider: 'VIDEO_GEMINI', model: 'gemini-omni-1.2-flash' },
    ],
  ],
  [
    MediaKind.AUDIO,
    // One target: image-service walks the voice list itself, so a failure there is already a fallback.
    [{ provider: 'AUDIO_AUTO', model: 'auto' }],
  ],
]);
/** At most this many provider attempts per tool call. */
export const MEDIA_FALLBACK_MAX_ATTEMPTS = 3;

/**
 * Create-intent words. The tools are offered only when the user asks to MAKE media, not to talk
 * about it: a discussion lead ("explain how diffusion makes images") or an echo request ("say the
 * exact words: Image generated: done") vetoes the offer; otherwise a create verb next to a media
 * noun, or the shared image/video intent classifier, allows it.
 */
export const MEDIA_POLITE_WORDS: ReadonlySet<string> = new Set([
  'please',
  'can',
  'could',
  'would',
  'will',
  'you',
  'kindly',
  'hey',
  'hi',
  'hello',
  'so',
  'ok',
  'okay',
  'now',
  'just',
  'i',
  'd',
  'like',
  'want',
  'need',
  'to',
  'me',
]);
export const MEDIA_DISCUSSION_LEADS: ReadonlySet<string> = new Set([
  'explain',
  'what',
  'whats',
  "what's",
  'how',
  'why',
  'describe',
  'tell',
  'define',
  'compare',
  'summarize',
  'summarise',
  'difference',
  'who',
  'when',
  'where',
  'which',
  'is',
  'are',
  'does',
  'do',
  'did',
  'review',
  'critique',
  'analyze',
  'analyse',
  'list',
  'teach',
]);
export const MEDIA_ECHO_LEADS: ReadonlySet<string> = new Set([
  'say',
  'repeat',
  'echo',
  'print',
  'type',
  'quote',
  'spell',
  'translate',
  'reply',
  'respond',
  'output',
  'answer',
]);
export const MEDIA_ECHO_PHRASES: readonly string[] = ['exact words', 'word for word', 'verbatim'];
export const MEDIA_CREATE_VERBS: ReadonlySet<string> = new Set([
  'say',
  'draw',
  'paint',
  'sketch',
  'create',
  'make',
  'generate',
  'produce',
  'design',
  'render',
  'illustrate',
  'animate',
  'compose',
  'sing',
  'speak',
  'narrate',
  'voice',
  'read',
  'aloud',
  'show',
  'give',
  'want',
  'need',
  'get',
  'put',
  'build',
  'whip',
  'cook',
  'imagine',
  'ارسم',
  'اصنع',
  'صمم',
  'أنشئ',
  'انشئ',
  'اعمل',
  'ولد',
]);

/** Words that decide the kind of media when the shared video and image classifiers are silent. */
export const MEDIA_AUDIO_WORDS: ReadonlySet<string> = new Set([
  'voice',
  'narration',
  'sound',
  'sounds',
  'audio',
  'voiceover',
  'voiceovers',
  'voice-over',
  'song',
  'songs',
  'music',
  'melody',
  'jingle',
  'soundtrack',
  'podcast',
  'speech',
  'tts',
  'sing',
  'speak',
  'aloud',
  'narrate',
]);
export const MEDIA_MUSIC_WORDS: ReadonlySet<string> = new Set([
  'song',
  'songs',
  'music',
  'melody',
  'jingle',
  'soundtrack',
  'sing',
]);
export const MEDIA_IMAGE_WORDS: ReadonlySet<string> = new Set([
  'image',
  'images',
  'picture',
  'pictures',
  'photo',
  'photos',
  'drawing',
  'illustration',
  'logo',
  'icon',
  'wallpaper',
  'poster',
  'artwork',
  'sketch',
  'painting',
  'avatar',
  'draw',
  'paint',
]);

/**
 * Words that mark a spoken-word or sound request. A message that starts with an echo verb ("say ...")
 * is a request for audio, not an echo, when one of these is in it ("say hello in a calm voice as
 * audio"); "say the exact words: ..." without them stays an echo and gets no tool.
 */
export const MEDIA_AUDIO_REQUEST_MARKERS: ReadonlySet<string> = new Set([
  'audio',
  'aloud',
  'voice',
  'voiceover',
  'speech',
  'narration',
  'podcast',
  'song',
  'music',
]);

/** Told to a backup model that gets no media tools, once the platform has taken the media of the request. */
export const MEDIA_BESIDE_ANSWER_NOTE =
  'The platform itself handles the picture, video, speech or song asked for in this message and shows it with your reply. Write only the rest of what was asked, as text. Never say you cannot make media or have no tool. If nothing else was asked, reply with one short sentence.';
