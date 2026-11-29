/** What videos.list says about an uploaded video. */
export enum HighlightProcessingVerdict {
  PROCESSING = 'PROCESSING',
  PUBLISHED = 'PUBLISHED',
  REJECTED = 'REJECTED',
  /** Processing failed, or the video is gone. */
  FAILED = 'FAILED',
}
