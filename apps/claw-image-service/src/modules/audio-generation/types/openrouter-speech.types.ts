export type OpenRouterSpeechOptions = {
  /** Largest input one call may carry; the model's own limit when known, else the fallback. */
  maxCharacters?: number;
  /** Delivery direction; sent only to a model that lists it. */
  instructions?: string;
  /** Speech speed; only sent when it is not the default 1. */
  speed?: number;
};

/** The voices one OpenRouter speech model takes, and the one sent when the user picked none of them. */
export type OpenRouterVoiceCatalog = {
  defaultVoice: string;
  voices: readonly string[];
};

/** The `speed` range one family of OpenRouter speech models takes. */
export type OpenRouterSpeedRange = {
  prefix: string;
  min: number;
  max: number;
};
