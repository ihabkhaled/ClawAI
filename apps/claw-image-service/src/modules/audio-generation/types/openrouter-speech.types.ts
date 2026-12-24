export type OpenRouterSpeechOptions = {
  /** Largest input one call may carry; the model's own limit when known, else the fallback. */
  maxCharacters?: number;
  /** Delivery direction for models that accept it. */
  instructions?: string;
  /** Speech speed; only sent when it is not the default 1. */
  speed?: number;
};
