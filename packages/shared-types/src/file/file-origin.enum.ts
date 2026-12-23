/** Where a file's content first came from. Every derivative keeps it. */
export enum FileOrigin {
  UPLOAD = 'upload',
  GENERATED = 'generated',
  LINK = 'link',
  /** Audio or video of a media platform (YouTube and similar). */
  PLATFORM = 'platform',
}
