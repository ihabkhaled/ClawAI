/** What a delivered lossy conversion dropped. Shown to the user, never silent. */
export enum FileLossNote {
  LAYOUT = 'layout',
  FORMATTING = 'formatting',
  QUALITY = 'quality',
  FORMULAS = 'formulas',
  ANIMATION = 'animation',
  TRANSPARENCY = 'transparency',
  METADATA = 'metadata',
}
