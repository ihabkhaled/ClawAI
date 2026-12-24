/** One stored video id with the channel that can be asked about it. */
export type HighlightStoredVideo = {
  id: string;
  accountId: string | null;
  videoId: string | null;
  publishAt: Date | null;
  visibility: string;
};
