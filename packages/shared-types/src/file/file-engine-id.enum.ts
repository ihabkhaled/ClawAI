/** One per matrix file under `matrix/`. Slideshows run on `video` (same queue, same limits). `motion` and `assemble` are the two heavy engines: asked for by name, one at a time. */
export enum FileEngineId {
  CREATE = 'create',
  DATA = 'data',
  ARCHIVE = 'archive',
  IMAGE = 'image',
  AUDIO = 'audio',
  VIDEO = 'video',
  PDF = 'pdf',
  NICHE = 'niche',
  VISUALS = 'visuals',
  LINK = 'link',
  OFFICE = 'office',
  OFFICE_EDIT = 'office-edit',
  OCR = 'ocr',
  PROJECT = 'project',
  COMPARE = 'compare',
  MAIL_MERGE = 'mail-merge',
  TRANSLATE = 'translate',
  /** A drawn video from a storyboard. Heavy: asked for by name, one at a time. */
  MOTION = 'motion',
  /** Clips, voice and music joined into one video. Heavy: asked for by name, one at a time. */
  ASSEMBLE = 'assemble',
}
