/** The kinds of media a chat model can make with a media tool. */
export enum MediaGenerationKind {
  IMAGE = 'image',
  VIDEO = 'video',
  AUDIO = 'audio',
  /** A storyboarded video: price and Start, steps, then a player (ADR-329). Not a single clip. */
  VIDEO_PROJECT = 'videoProject',
}
