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
}

export type VideoProjectReplyKey = keyof VideoProjectReplies;
