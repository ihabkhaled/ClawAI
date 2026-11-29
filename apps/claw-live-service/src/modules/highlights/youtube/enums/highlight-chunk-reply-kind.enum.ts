/** One answer of the resumable upload protocol. */
export enum HighlightChunkReplyKind {
  /** 200 or 201 with a video id. */
  COMPLETED = 'COMPLETED',
  /** 308. */
  INCOMPLETE = 'INCOMPLETE',
  /** 404 or 410: the session no longer exists. */
  GONE = 'GONE',
  /** A success answer without a readable video id: YouTube may have the video. */
  UNREADABLE = 'UNREADABLE',
  FAILED = 'FAILED',
}
