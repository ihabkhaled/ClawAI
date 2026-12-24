/** Every sentence the chat says itself about a multi-shot video. Placeholder: {max}. */
export interface VideoProjectReplies {
  planned: string;
  notAvailable: string;
  tooLong: string;
  noCredit: string;
  freeUsed: string;
  freeNeedsDrawn: string;
  unpriced: string;
  couldNotWrite: string;
  refused: string;
  failed: string;
}

export type VideoProjectReplyKey = keyof VideoProjectReplies;
