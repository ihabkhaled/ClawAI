/** What the matrix matches on for the source. none = new content; text = paste, previous answer, txt, md, html. */
export enum FileInputFamily {
  NONE = 'none',
  TEXT = 'text',
  DOCUMENT = 'document',
  SPREADSHEET = 'spreadsheet',
  PRESENTATION = 'presentation',
  PDF = 'pdf',
  DATA = 'data',
  IMAGE = 'image',
  AUDIO = 'audio',
  VIDEO = 'video',
  SUBTITLE = 'subtitle',
  ARCHIVE = 'archive',
  LINK = 'link',
  PLATFORM_LINK = 'platform_link',
}
