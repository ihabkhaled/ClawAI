// A local-only turn (LOCAL_ONLY / PRIVACY_FIRST message, or such a thread): what may leave the stack.

/** An Ollama tag the local daemon forwards to ollama.com (`:cloud`, `-cloud`): a cloud model. */
export const CLOUD_FORWARDED_MODEL_TAG = /[:-]cloud$/iu;

export const LOCAL_ONLY_BLOCKED_CODE = 'LOCAL_ONLY_CLOUD_MODEL_BLOCKED';
export const LOCAL_ONLY_BLOCKED_MESSAGE = 'This turn is local-only, so no cloud model was called.';

export const JUDGE_MODEL_LOCAL_ONLY_SUMMARY =
  'This conversation is local-only, so the cloud judge was not used.';
export const CRITIC_MODEL_LOCAL_ONLY_SUMMARY =
  'This conversation is local-only, so the cloud critic was not used.';

/** The image generators that run on the operator's own hardware (the `local-ai` compose profile). */
export const LOCAL_ONLY_LAB_IMAGE_PROVIDERS: ReadonlySet<string> = new Set([
  'IMAGE_LOCAL',
  'IMAGE_LOCAL_COMFYUI',
]);

/** Routing's refusal of a privacy-first turn with no local model (`routingRefusalCode`). */
export const PRIVACY_FIRST_REFUSED_MESSAGE =
  'Privacy-first mode only uses models on this server, and no local model is available. Start a local model or choose another routing mode.';
export const PRIVACY_FIRST_REFUSED_MESSAGE_KEY = 'chat.errors.privacyFirstNoLocalModel';

export const LOCAL_ONLY_LAB_REFUSED_MESSAGE =
  'This conversation is local-only. Pick only models that run on this server.';
export const LOCAL_ONLY_LAB_REFUSED_MESSAGE_KEY = 'chat.errors.localOnlyConversationCloudModel';
