// A local-only turn (LOCAL_ONLY / PRIVACY_FIRST message, or such a thread): what may leave the stack.

/** An Ollama tag the local daemon forwards to ollama.com (`:cloud`, `-cloud`): a cloud model. */
export const CLOUD_FORWARDED_MODEL_TAG = /[:-]cloud$/iu;

export const LOCAL_ONLY_BLOCKED_CODE = 'LOCAL_ONLY_CLOUD_MODEL_BLOCKED';
export const LOCAL_ONLY_BLOCKED_MESSAGE = 'This turn is local-only, so no cloud model was called.';

export const JUDGE_MODEL_LOCAL_ONLY_SUMMARY =
  'This conversation is local-only, so the cloud judge was not used.';
export const CRITIC_MODEL_LOCAL_ONLY_SUMMARY =
  'This conversation is local-only, so the cloud critic was not used.';
