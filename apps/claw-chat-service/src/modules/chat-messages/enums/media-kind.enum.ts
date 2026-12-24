/** The kinds of media a chat model can ask the platform to make with a tool. */
export enum MediaKind {
  IMAGE = 'image',
  VIDEO = 'video',
  AUDIO = 'audio',
  /** A multi-shot video project (storyboard, quote, Start); its card kind on the wire is `videoProject`. */
  VIDEO_PROJECT = 'videoProject',
}
