/** Every sentence the chat says itself about a multi-shot video. Placeholders: {max}, {price}. */
export interface VideoProjectReplies {
  planned: string;
  notAvailable: string;
  tooLong: string;
  noCredit: string;
  noCreditPriced: string;
  freeUsed: string;
  freeNeedsDrawn: string;
  unpriced: string;
  couldNotWrite: string;
  refused: string;
  failed: string;
  /** A story lost through our fault, past the hourly give-back limit: charged, and said. */
  chargedOverLimit: string;
  /** Added to `planned` when the user's own model wrote the story. */
  storyCost: string;
  /** The create got no answer, so it is not known whether the project exists. */
  unconfirmed: string;
}

export type VideoProjectReplyKey = keyof VideoProjectReplies;
